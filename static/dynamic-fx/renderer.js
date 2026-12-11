import {KEYBOARD,keyPosition} from './engine.js?v=staffkeyboard273';
import {stageCamera,noteFallLane,noteRiseLane,NOTE_BAR_Z} from './stageCamera.js?v=keyboard24&fullHeightFall1';
import {normalizeNoteBarMode,risingNoteRect} from './note-bars.js?v=19';
import {PortraitLookaheadController} from './lookaheadCamera.js?v=dynamic16h';
import {colorFromVelocity} from './dynamics.js?v=aurora3';
import {buildKeyboard,HIT_Y,FRONT_Y} from './keyboardMesh.js?v=dynamic16h';
import * as S from './shaders.js?v=boundary8';
import {normalizeBoundaryLight,boundaryGeometry,boundaryPulses} from './boundary-light.js?v=boundary8';

function makeProgram(gl,v,f){
  function shader(type,src){const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh)+'\n'+src);return sh}
  const program=gl.createProgram(),vert=shader(gl.VERTEX_SHADER,v),frag=shader(gl.FRAGMENT_SHADER,f);
  gl.attachShader(program,vert);gl.attachShader(program,frag);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.deleteShader(vert);gl.deleteShader(frag);return program;
}
function attrib(gl,location,size,stride,offset){gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,stride*4,offset*4)}
function meshBuffer(gl,data,stride,layouts,usage){
  const vao=gl.createVertexArray(),buffer=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data,usage??gl.STATIC_DRAW);
  for(const [loc,size,offset] of layouts)attrib(gl,loc,size,stride,offset);
  gl.bindVertexArray(null);
  return {vao,buffer,count:data.length/stride,stride};
}
function updateBuffer(gl,mesh,data){gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);mesh.count=data.length/mesh.stride;}
function createTarget(gl,w,h,depth=false){
  const fbo=gl.createFramebuffer(),tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
  let rb=null;if(depth){rb=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,rb);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rb);}
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('WebGL 프레임버퍼 생성 실패');
  let msaaFbo=null,msaaColor=null,msaaDepth=null,samples=0;
  // WebGL canvas antialias:true does NOT antialias an ordinary offscreen FBO.
  // Draw into a multisampled renderbuffer and resolve it into the scene texture.
  if(depth){
    samples=w*h>1920*1080?0:Math.min(4,Number(gl.getParameter(gl.MAX_SAMPLES))||0);
    if(samples>=2){
      msaaFbo=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,msaaFbo);
      msaaColor=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,msaaColor);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,gl.RGBA8,w,h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,msaaColor);
      msaaDepth=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,msaaDepth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,gl.DEPTH_COMPONENT24,w,h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,msaaDepth);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
        throw Error('WebGL MSAA 프레임버퍼 생성 실패');
      }
    }
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);return {fbo,tex,rb,w,h,msaaFbo,msaaColor,msaaDepth,samples};
}
function disposeTarget(gl,t){if(!t)return;gl.deleteFramebuffer(t.fbo);gl.deleteTexture(t.tex);
  if(t.rb)gl.deleteRenderbuffer(t.rb);
  if(t.msaaFbo)gl.deleteFramebuffer(t.msaaFbo);
  if(t.msaaColor)gl.deleteRenderbuffer(t.msaaColor);
  if(t.msaaDepth)gl.deleteRenderbuffer(t.msaaDepth);
}
function bindTexture(gl,location,tex,slot=0){gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(location,slot)}
function addNote(buf,offset,x,lo,hi,width,c){
  const x0=x-width/2,x1=x+width/2,z=NOTE_BAR_Z,r=c[0],g=c[1],b=c[2];
  buf[offset]=x0;buf[offset+1]=lo;buf[offset+2]=z;buf[offset+3]=r;buf[offset+4]=g;buf[offset+5]=b;buf[offset+6]=0;buf[offset+7]=0;
  buf[offset+8]=x1;buf[offset+9]=lo;buf[offset+10]=z;buf[offset+11]=r;buf[offset+12]=g;buf[offset+13]=b;buf[offset+14]=1;buf[offset+15]=0;
  buf[offset+16]=x1;buf[offset+17]=hi;buf[offset+18]=z;buf[offset+19]=r;buf[offset+20]=g;buf[offset+21]=b;buf[offset+22]=1;buf[offset+23]=1;
  buf[offset+24]=x0;buf[offset+25]=lo;buf[offset+26]=z;buf[offset+27]=r;buf[offset+28]=g;buf[offset+29]=b;buf[offset+30]=0;buf[offset+31]=0;
  buf[offset+32]=x1;buf[offset+33]=hi;buf[offset+34]=z;buf[offset+35]=r;buf[offset+36]=g;buf[offset+37]=b;buf[offset+38]=1;buf[offset+39]=1;
  buf[offset+40]=x0;buf[offset+41]=hi;buf[offset+42]=z;buf[offset+43]=r;buf[offset+44]=g;buf[offset+45]=b;buf[offset+46]=0;buf[offset+47]=1;
  return offset+48;
}
function ensureFloatCapacity(buf,needed){
  if(buf.length>=needed)return buf;
  let size=Math.max(256,buf.length);while(size<needed)size*=2;
  const next=new Float32Array(size);next.set(buf);return next;
}
function lowerBoundNotes(notes,time){
  let lo=0,hi=notes.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(notes[mid].start<time)lo=mid+1;else hi=mid;}
  return lo;
}
function addLine(){const y=HIT_Y,z=.44;const width=KEYBOARD.totalWidth/2+.12;const out=[];
  for(const [x,dy,u,v] of [[-width,-.09,0,0],[width,-.09,1,0],[width,.09,1,1],[-width,-.09,0,0],[width,.09,1,1],[-width,.09,0,1]])out.push(x,y+dy,z,u,v);
  return new Float32Array(out);
}
export class DynamicFXRenderer{
 constructor(canvas,settings){this.canvas=canvas;this.settings=settings;
  // The final shader writes *straight* RGB + alpha. With the browser's
  // default premultipliedAlpha:true, bright RGB behind a small alpha is
  // incorrectly treated as premultiplied and bleaches photos underneath.
  // Explicitly choose straight-alpha compositing for this full-stage layer.
  const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:false,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  if(!gl)throw Error('WebGL2를 지원하는 Chrome 또는 Safari가 필요합니다');
  this.gl=gl;this.programs={
   bg:makeProgram(gl,S.FULLSCREEN_VERT,S.BACKGROUND_FRAG),
   geometry:makeProgram(gl,S.GEOMETRY_VERT,S.GEOMETRY_FRAG),
   notes:makeProgram(gl,S.NOTE_VERT,S.NOTE_FRAG),
   sprites:makeProgram(gl,S.SPRITE_VERT,S.SPRITE_FRAG),
   line:makeProgram(gl,S.LINE_VERT,S.LINE_FRAG),
   boundary:makeProgram(gl,S.BOUNDARY_VERT,S.BOUNDARY_FRAG),
   bright:makeProgram(gl,S.FULLSCREEN_VERT,S.BRIGHT_FRAG),
   blur:makeProgram(gl,S.FULLSCREEN_VERT,S.BLUR_FRAG),
   copy:makeProgram(gl,S.FULLSCREEN_VERT,S.COPY_FRAG),
   compose:makeProgram(gl,S.FULLSCREEN_VERT,S.COMPOSITE_FRAG),
  };
  // Per-linked-program locations, including null (optimized-out uniforms).
  // Programs are immutable for the lifetime of this renderer.
  this.fastPath1665={uniformLookups:0,maxTextureQueries:1,resizeChecks:0,rectFallbacks:0,targetRebuilds:0};
  this.maxTextureSize1665=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  this.uniforms1665={};
  const locations1665={"bg":["uTime","uResolution","uBackgroundAlpha","uPaletteColor","uPaletteBackground","uTextureMode"],"geometry":["uVP","uKeyLight[0]","uKeyPress[0]","uKeyX[0]","uGlowGain","uTime","uCustomKeys","uWhiteKey","uBlackKey","uWhiteBrightness","uBlackBrightness","uReflectionGain","uSurfaceTint"],"notes":["uVP","uEmissionMode"],"line":["uVP","uIntensity","uColor"],"sprites":["uVP","uPixelScale"],"blur":["uStep","uTexture"],"compose":["uBloomIntensity","uScene","uBloom","uWideBloom"],"bright":["uTexture"],"copy":["uTexture"]};
  for(const [key,names] of Object.entries(locations1665)){
    this.uniforms1665[key]={};
    for(const name of names){this.uniforms1665[key][name]=gl.getUniformLocation(this.programs[key],name);this.fastPath1665.uniformLookups++;}
  }
  this.boundaryLoc=Object.fromEntries(['uCenterY','uHalfHeight','uResolution','uKeyboardRange',
    'uStyle','uStrength','uThickness','uReaction','uScale','uColorLow','uColorHigh',
    'uEmissionMode','uTime','uSpeed','uPulseCount','uPulses[0]'].map(name=>
      [name,gl.getUniformLocation(this.programs.boundary,name)]));
  this.fastPath1665.uniformLookups+=Object.keys(this.boundaryLoc).length;
  this.key=meshBuffer(gl,buildKeyboard(),8,[[0,3,0],[1,3,3],[2,1,6],[3,1,7]]);
  this.notes=meshBuffer(gl,new Float32Array(),8,[[0,3,0],[1,3,3],[2,2,6]],gl.DYNAMIC_DRAW);
  this.sprites=meshBuffer(gl,new Float32Array(),10,[[0,3,0],[1,3,3],[2,1,6],[3,1,7],[4,1,8],[5,1,9]],gl.DYNAMIC_DRAW);
  this.line=meshBuffer(gl,addLine(),5,[[0,3,0],[1,2,3]]);
  this.keyX=new Float32Array(KEYBOARD.keys.map(k=>k.x));
  this.keyPress=new Float32Array(88);
  this._zeroKeyLights=new Float32Array(88*4);
  this._emptyPulses={count:0,values:new Float32Array(16)};
  this._noteBuf=new Float32Array(48*64);
  this._spriteBuf=new Float32Array(10*256);
  this._noteIndex=null;
  this.cameraFocusX=0;this.lookahead=new PortraitLookaheadController();this.lastFraming=null;this.lastCameraTime=0;this.screen=null;this.emission=null;this.a=null;this.b=null;this.c=null;this.d=null;this.frameCount=0;this.gl.enable(gl.BLEND);
 }
 resize(){const gl=this.gl,canvas=this.canvas;
  this.fastPath1665.resizeChecks++;
  // Preserve live CSS layout sizing (including preview transforms). Avoid
  // boundingClientRect unless a client dimension is actually unavailable.
  const cw=canvas.clientWidth,ch=canvas.clientHeight;
  let rect=null;if(!cw||!ch){this.fastPath1665.rectFallbacks++;rect=canvas.getBoundingClientRect();}
  const w=Math.max(32,Math.round(cw||rect.width));
  const h=Math.max(32,Math.round(ch||rect.height));
  if(w>this.maxTextureSize1665||h>this.maxTextureSize1665)
    throw Error(`WebGL2 render target cannot fit ${w}×${h}`);
  if(w===canvas.width&&h===canvas.height&&this.screen&&this.emission&&this.a&&this.b&&this.c&&this.d)return;
  this.fastPath1665.targetRebuilds++;
  canvas.width=w;canvas.height=h;
  disposeTarget(gl,this.screen);disposeTarget(gl,this.emission);disposeTarget(gl,this.a);disposeTarget(gl,this.b);disposeTarget(gl,this.c);disposeTarget(gl,this.d);
  this.screen=createTarget(gl,w,h,true);this.emission=createTarget(gl,w,h);this.a=createTarget(gl,Math.max(1,w>>1),Math.max(1,h>>1));this.b=createTarget(gl,Math.max(1,w>>1),Math.max(1,h>>1));
  this.c=createTarget(gl,Math.max(1,w>>2),Math.max(1,h>>2));this.d=createTarget(gl,Math.max(1,w>>2),Math.max(1,h>>2));
 }
 resetCamera(){this.cameraFocusX=0;this.lookahead.reset();this.lastFraming=null;this.lastCameraTime=0;}
 // The same small GPU ribbon is drawn into the scene and bloom emission
 // targets, so preview, seeking and MP4 export use identical pixels.
 drawBoundary(camera,keyLights,w,h,time,emission=false){
  const settings=normalizeBoundaryLight(this.settings.boundaryLight);
  if(settings.styleId===0||settings.strength<=0)return;
  const g=boundaryGeometry(camera,w,h,KEYBOARD.totalWidth,HIT_Y,.038);
  if(g.right<=g.left)return;
  const gl=this.gl,loc=this.boundaryLoc;
  const colors=this.settings.colorStops||[];
  const hex=settings.color;
  const custom=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  const low=settings.colorMode==='custom'?custom:(colors[0]||[.3,.7,.9]);
  const high=settings.colorMode==='custom'?custom:(colors.at(-1)||low);
  const pulses=[3,7,8].includes(settings.styleId)
    ?boundaryPulses(keyLights,this.keyX,camera):this._emptyPulses;
  gl.useProgram(this.programs.boundary);
  gl.uniform1f(loc.uCenterY,g.y);gl.uniform1f(loc.uHalfHeight,g.halfHeight);
  gl.uniform2f(loc.uResolution,w,h);gl.uniform2f(loc.uKeyboardRange,g.left,g.right);
  gl.uniform1i(loc.uStyle,settings.styleId);gl.uniform1f(loc.uStrength,settings.strength);
  gl.uniform1f(loc.uThickness,settings.thickness);gl.uniform1f(loc.uReaction,settings.reaction);
  gl.uniform1f(loc.uScale,g.scale);gl.uniform3fv(loc.uColorLow,low);gl.uniform3fv(loc.uColorHigh,high);
  gl.uniform1f(loc.uEmissionMode,emission?1:0);
  gl.uniform1f(loc.uTime,time);gl.uniform1f(loc.uSpeed,settings.speed);
  gl.uniform1i(loc.uPulseCount,pulses.count);gl.uniform2fv(loc['uPulses[0]'],pulses.values);
  gl.disable(gl.DEPTH_TEST);gl.depthMask(false);gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA,settings.styleId===6&&!emission?gl.ONE_MINUS_SRC_ALPHA:gl.ONE);
  gl.bindVertexArray(null);gl.drawArrays(gl.TRIANGLES,0,6);
 }

 frame(engine,field,deltaSeconds=0){
  this.resize();const gl=this.gl,p=this.programs,w=this.canvas.width,h=this.canvas.height;
  const dt=Math.min(.12,Math.max(0,deltaSeconds));
  const zoom=this.settings.cameraZoom||1;
  let focus=0;
  if(zoom>1.01 && this.settings.cameraFollow){
    let weighted=0,total=0;
    for(const v of engine.voices){
      const key=keyPosition(v.midi);
      if(!key)continue;
      const age=Math.max(0,engine.time-v.startedAt);
      const relevance=(v.state==='held'?1:.50)*Math.exp(-age/3.6)*(.25+v.velocity/127);
      if(relevance>.025){weighted+=key.x*relevance;total+=relevance;}
    }
    if(total>0)focus=weighted/total;
  }
  const portrait=h>w*1.04;
  const predictive=portrait&&this.settings.portraitAutoFrame;
  if(!predictive&&this.lastFraming){this.lookahead.reset();this.lastFraming=null;}
  const frame=predictive?this.lookahead.update(engine.notes,engine.voices,engine.time,
    this.settings.cameraLeadSeconds??5,w/h,dt,KEYBOARD.totalWidth,this.settings.cameraSmoothness??1):null;
  const smoothing=1-Math.exp(-dt*2.0);
  if(!predictive)this.cameraFocusX+=(focus-this.cameraFocusX)*smoothing;
  const camera=stageCamera(w,h,KEYBOARD.totalWidth,HIT_Y,FRONT_Y,
    frame?{visibleWidth:frame.visibleWidth,tilt:this.settings.cameraTilt,focusX:frame.focusX,
      verticalOffsetPct:this.settings.cameraVerticalOffsetPct}:
      {zoom,tilt:this.settings.cameraTilt,focusX:this.cameraFocusX,
        verticalOffsetPct:this.settings.cameraVerticalOffsetPct});
  this.lastFraming=frame;
  this.lastCamera=camera;
  const VP=camera.matrix;
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.screen.msaaFbo||this.screen.fbo);
  gl.viewport(0,0,w,h);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
  gl.useProgram(p.bg);gl.uniform1f(this.uniforms1665.bg['uTime'],engine.time);
  gl.uniform2f(this.uniforms1665.bg['uResolution'],w,h);
  gl.uniform1f(this.uniforms1665.bg['uBackgroundAlpha'],this.settings.backgroundAlpha??.94);
  gl.uniform3fv(this.uniforms1665.bg['uPaletteColor'],this.settings.backgroundColor||[0,0,0]);
  gl.uniform1f(this.uniforms1665.bg['uPaletteBackground'],this.settings.paletteBackground?1:0);
  gl.uniform1i(this.uniforms1665.bg['uTextureMode'],this.settings.textureMode||0);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  const keyLights=engine.keyLights(),pressTargets=engine.keyPressTargets();
  // Unlike the old fixed cyan hitline, the strike line reflects the current
  // MIDI velocity colors. Multiple simultaneous notes mix by light energy.
  const hitlineColor=[0,0,0];let hitlineEnergy=0;
  for(let i=0;i<88;i++){
    const offset=i*4,energy=Math.max(0,keyLights[offset+3]);
    if(energy<.05)continue;
    for(let c=0;c<3;c++)hitlineColor[c]+=keyLights[offset+c]*energy;
    hitlineEnergy+=energy;
  }
  if(hitlineEnergy>.001){for(let c=0;c<3;c++)hitlineColor[c]/=hitlineEnergy;}
  else hitlineColor.splice(0,3,.35,.75,.98);
  const pressStep=Math.min(.05,dt);
  for(let i=0;i<88;i++){
    const target=pressTargets[i];
    const tau=target>this.keyPress[i]?.024:.075;
    this.keyPress[i]+=(target-this.keyPress[i])*(1-Math.exp(-pressStep/tau));
  }
  gl.useProgram(p.geometry);gl.uniformMatrix4fv(this.uniforms1665.geometry['uVP'],false,VP);
  gl.uniform4fv(this.uniforms1665.geometry['uKeyLight[0]'],this.settings.showGlow?keyLights:this._zeroKeyLights);
  gl.uniform1fv(this.uniforms1665.geometry['uKeyPress[0]'],this.keyPress);
  gl.uniform1fv(this.uniforms1665.geometry['uKeyX[0]'],this.keyX);
  gl.uniform1f(this.uniforms1665.geometry['uGlowGain'],this.settings.masterGlow);
  gl.uniform1f(this.uniforms1665.geometry['uTime'],engine.time);
  gl.uniform1f(this.uniforms1665.geometry['uCustomKeys'],this.settings.keyColors?1:0);
  gl.uniform3fv(this.uniforms1665.geometry['uWhiteKey'],this.settings.keyColors?.white||[.876,.868,.848]);
  gl.uniform3fv(this.uniforms1665.geometry['uBlackKey'],this.settings.keyColors?.black||[.022,.027,.038]);
  const material=this.material||{white:1,black:1,reflection:1,tint:[1,1,1]};
  gl.uniform1f(this.uniforms1665.geometry['uWhiteBrightness'],material.white);
  gl.uniform1f(this.uniforms1665.geometry['uBlackBrightness'],material.black);
  gl.uniform1f(this.uniforms1665.geometry['uReflectionGain'],material.reflection);
  gl.uniform3fv(this.uniforms1665.geometry['uSurfaceTint'],material.tint);
  gl.bindVertexArray(this.key.vao);gl.drawArrays(gl.TRIANGLES,0,this.key.count);
  // Note bars use only absolute MIDI time: export, scrubbing and preview
  // produce the same shapes. Rise starts at note-on and leaves a moving tail
  // after note-off; no per-frame animation state is accumulated.
  const noteMode=normalizeNoteBarMode(this.settings.noteBarMode);
  let noteLen=0;
  if(this.settings.showNotes&&noteMode!=='off'){
   const fallSeconds=Math.max(.1,Number(this.settings.noteFallSeconds)||2.8);
   const {speed,roof}=noteFallLane(camera,fallSeconds,portrait,HIT_Y);
   const riseLane=noteRiseLane(camera,fallSeconds,portrait,HIT_Y);
   const riseSpeed=riseLane.speed*Math.max(.35,Math.min(2,Number(this.settings.noteRiseSpeed)||1));
   const riseTravel=(riseLane.roof-HIT_Y)/riseSpeed;
   const drawFall=noteMode==='fall'||noteMode==='both';
   const drawRise=noteMode==='rise'||noteMode==='both';
   const tm=engine.time,notes=engine.notes;
   let idx=this._noteIndex;
   if(!idx||idx.notes!==notes||idx.length!==notes.length){
    let maxDur=0,sorted=true,prev=-Infinity;
    for(let i=0;i<notes.length;i++){
     const n=notes[i];if(n.start<prev)sorted=false;prev=n.start;
     const d=n.end-n.start;if(d>maxDur)maxDur=d;
    }
    idx=this._noteIndex={notes,length:notes.length,maxDur,sorted};
   }
   const minStart=tm-idx.maxDur-(drawRise?Math.max(.05,riseTravel):.05);
   const maxStart=drawFall?tm+fallSeconds+.1:tm;
   const i0=idx.sorted?lowerBoundNotes(notes,minStart):0;
   for(let i=i0;i<notes.length;i++){
    const n=notes[i];
    if(idx.sorted&&n.start>maxStart)break;
    const fallVisible=drawFall&&n.start<=tm+fallSeconds+.1&&n.end>=tm-.05;
    const riseVisible=drawRise&&n.start<=tm&&n.end+riseTravel>=tm;
    if(!fallVisible&&!riseVisible)continue;
    const k=keyPosition(n.midi);if(!k)continue;
    const color=n.staffColor||colorFromVelocity(n.velocity,this.settings);
    if(fallVisible){
     const lo=Math.max(HIT_Y+.04,HIT_Y+(n.start-tm)*speed);
     const hi=Math.min(roof,HIT_Y+(n.end-tm)*speed);
     if(hi>lo+.018){this._noteBuf=ensureFloatCapacity(this._noteBuf,noteLen+48);noteLen=addNote(this._noteBuf,noteLen,k.x,lo,hi,k.width*(k.black?.83:.82),color);}
    }
    if(riseVisible){
     const shape=risingNoteRect(n,tm,{hitY:HIT_Y,roof:riseLane.roof,speed:riseSpeed});
     if(shape){
       // A narrower core helps visually distinguish simultaneously falling
       // and rising bars without painting a bright rectangular glow.
       const factor=noteMode==='both'?.58:.82;
       this._noteBuf=ensureFloatCapacity(this._noteBuf,noteLen+48);
       noteLen=addNote(this._noteBuf,noteLen,k.x,shape.lo,shape.hi,k.width*factor,color);
     }
    }
   }
  }
  // Clear stale geometry when switching to Off or switching projects.
  updateBuffer(gl,this.notes,this._noteBuf.subarray(0,noteLen));
  if(this.notes.count){
   gl.useProgram(p.notes);gl.uniformMatrix4fv(this.uniforms1665.notes['uVP'],false,VP);
   gl.uniform1f(this.uniforms1665.notes['uEmissionMode'],0);
   gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
   gl.bindVertexArray(this.notes.vao);gl.drawArrays(gl.TRIANGLES,0,this.notes.count);
  }
  if(this.settings.showHitline&&normalizeBoundaryLight(this.settings.boundaryLight).styleId===0){
   gl.useProgram(p.line);gl.uniformMatrix4fv(this.uniforms1665.line['uVP'],false,VP);
   gl.uniform1f(this.uniforms1665.line['uIntensity'],.6);
   gl.uniform3fv(this.uniforms1665.line['uColor'],hitlineColor);
   gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.disable(gl.DEPTH_TEST);gl.depthMask(false);
   gl.bindVertexArray(this.line.vao);gl.drawArrays(gl.TRIANGLES,0,this.line.count);
  }
  this.drawBoundary(camera,keyLights,w,h,engine.time,false);
  let spriteLen=0;
  if(this.settings.showParticles){
   const vd=field.vertexData();
   if(vd.length){this._spriteBuf=ensureFloatCapacity(this._spriteBuf,vd.length);this._spriteBuf.set(vd,0);spriteLen=vd.length;}
  }
  if(this.settings.showGlow){
   const lights=keyLights,glowSize=this.settings.glowSize??1;
   this._spriteBuf=ensureFloatCapacity(this._spriteBuf,spriteLen+88*30);
   const sb=this._spriteBuf;
   for(let i=0;i<88;i++){
    const base=i*4,amount=lights[base+3],k=KEYBOARD.keys[i];if(amount<.015)continue;
    const energy=Math.min(1,amount/2.8),r=lights[base],g=lights[base+1],b=lights[base+2];
    // Two controlled scales: tight impact halo + broad low-alpha haze.
    // The old 130-170px sprite and unbounded alpha caused white clipping.
    sb[spriteLen]=k.x;sb[spriteLen+1]=HIT_Y+.02;sb[spriteLen+2]=.61;sb[spriteLen+3]=r;sb[spriteLen+4]=g;sb[spriteLen+5]=b;sb[spriteLen+6]=.30+.60*energy;sb[spriteLen+7]=(44+23*energy)*glowSize;sb[spriteLen+8]=3;sb[spriteLen+9]=0;spriteLen+=10;
    sb[spriteLen]=k.x;sb[spriteLen+1]=HIT_Y+.025;sb[spriteLen+2]=.57;sb[spriteLen+3]=r;sb[spriteLen+4]=g;sb[spriteLen+5]=b;sb[spriteLen+6]=.10+.14*energy;sb[spriteLen+7]=(98+28*energy)*glowSize;sb[spriteLen+8]=2;sb[spriteLen+9]=0;spriteLen+=10;
    const press=this.keyPress[i];
    if(press>.015){
     sb[spriteLen]=k.x;sb[spriteLen+1]=k.black?HIT_Y-.65:FRONT_Y+.24;sb[spriteLen+2]=k.black?.29:.17;sb[spriteLen+3]=r;sb[spriteLen+4]=g;sb[spriteLen+5]=b;sb[spriteLen+6]=.18+.55*press;sb[spriteLen+7]=24+12*press;sb[spriteLen+8]=3;sb[spriteLen+9]=0;spriteLen+=10;
    }
   }
  }
  updateBuffer(gl,this.sprites,this._spriteBuf.subarray(0,spriteLen));
  gl.useProgram(p.sprites);gl.uniformMatrix4fv(this.uniforms1665.sprites['uVP'],false,VP);
  gl.uniform1f(this.uniforms1665.sprites['uPixelScale'],h/800);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.disable(gl.DEPTH_TEST);gl.depthMask(false);
  gl.bindVertexArray(this.sprites.vao);gl.drawArrays(gl.POINTS,0,this.sprites.count);
  gl.bindVertexArray(null);gl.disable(gl.BLEND);gl.depthMask(true);
  if(this.screen.msaaFbo){
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this.screen.msaaFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.screen.fbo);
    gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  }
  // Selective bloom: render ONLY luminous objects to a separate emissive
  // texture. Extracting brightness from the combined scene made the ivory
  // keyboard bloom like a white rectangle and washed out all surface detail.
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.emission.fbo);gl.viewport(0,0,w,h);
  gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);gl.depthMask(false);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
  if(this.settings.showNotes&&this.notes.count){
    gl.useProgram(p.notes);gl.uniformMatrix4fv(this.uniforms1665.notes['uVP'],false,VP);
    gl.uniform1f(this.uniforms1665.notes['uEmissionMode'],1);
    gl.bindVertexArray(this.notes.vao);gl.drawArrays(gl.TRIANGLES,0,this.notes.count);
  }
  if(this.settings.showHitline&&normalizeBoundaryLight(this.settings.boundaryLight).styleId===0){
    gl.useProgram(p.line);gl.uniformMatrix4fv(this.uniforms1665.line['uVP'],false,VP);
    gl.uniform1f(this.uniforms1665.line['uIntensity'],.43);
   gl.uniform3fv(this.uniforms1665.line['uColor'],hitlineColor);
    gl.bindVertexArray(this.line.vao);gl.drawArrays(gl.TRIANGLES,0,this.line.count);
  }
  this.drawBoundary(camera,keyLights,w,h,engine.time,true);
  if(this.sprites.count){
    gl.useProgram(p.sprites);gl.uniformMatrix4fv(this.uniforms1665.sprites['uVP'],false,VP);
    gl.uniform1f(this.uniforms1665.sprites['uPixelScale'],h/800);
    gl.bindVertexArray(this.sprites.vao);gl.drawArrays(gl.POINTS,0,this.sprites.count);
  }
  gl.bindVertexArray(null);gl.disable(gl.BLEND);gl.depthMask(true);
  // Bright pass, separable Gaussian blur and final tone mapping.
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.a.fbo);gl.viewport(0,0,this.a.w,this.a.h);
  gl.useProgram(p.bright);bindTexture(gl,this.uniforms1665.bright['uTexture'],this.emission.tex);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.b.fbo);gl.useProgram(p.blur);
  const bloomRadius=this.settings.bloomRadius??1;
  bindTexture(gl,this.uniforms1665.blur['uTexture'],this.a.tex);gl.uniform2f(this.uniforms1665.blur['uStep'],bloomRadius/this.a.w,0);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.a.fbo);bindTexture(gl,this.uniforms1665.blur['uTexture'],this.b.tex);
  gl.uniform2f(this.uniforms1665.blur['uStep'],0,bloomRadius/this.a.h);gl.drawArrays(gl.TRIANGLES,0,3);
  // Wide, low-frequency bloom branch keeps particles atmospheric without
  // excessively widening the sharp flash core at the note-on point.
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.c.fbo);gl.viewport(0,0,this.c.w,this.c.h);
  gl.useProgram(p.copy);bindTexture(gl,this.uniforms1665.copy['uTexture'],this.a.tex);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.d.fbo);gl.useProgram(p.blur);
  bindTexture(gl,this.uniforms1665.blur['uTexture'],this.c.tex);gl.uniform2f(this.uniforms1665.blur['uStep'],bloomRadius/this.c.w,0);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.c.fbo);bindTexture(gl,this.uniforms1665.blur['uTexture'],this.d.tex);
  gl.uniform2f(this.uniforms1665.blur['uStep'],0,bloomRadius/this.c.h);gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);
  gl.useProgram(p.compose);bindTexture(gl,this.uniforms1665.compose['uScene'],this.screen.tex,0);
  bindTexture(gl,this.uniforms1665.compose['uBloom'],this.a.tex,1);
  bindTexture(gl,this.uniforms1665.compose['uWideBloom'],this.c.tex,2);
  gl.uniform1f(this.uniforms1665.compose['uBloomIntensity'],this.settings.glowBloom);
  gl.drawArrays(gl.TRIANGLES,0,3);
  this.frameCount++;
 }
 snapshot(){return new Promise(resolve=>this.canvas.toBlob(resolve,'image/png'))}
 dispose(){
  const gl=this.gl;
  for(const target of [this.screen,this.emission,this.a,this.b,this.c,this.d])disposeTarget(gl,target);
  for(const mesh of [this.key,this.notes,this.sprites,this.line]){gl.deleteBuffer(mesh.buffer);gl.deleteVertexArray(mesh.vao);}
  for(const program of Object.values(this.programs))gl.deleteProgram(program);
 }
}
