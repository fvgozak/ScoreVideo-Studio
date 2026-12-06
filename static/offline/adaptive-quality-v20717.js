/* V20717: decoded trial MP4 validation. Sample RGB without retaining full images. */
import {Input,BlobSource,MP4,CanvasSink} from './mediabunny.min.mjs';
export function sampleRgb17(rgba,width,height){
 if(rgba.length!==width*height*4)throw Error('Invalid raw frame');
 const step=Math.max(1,Math.ceil(Math.sqrt(width*height/262144))),out=new Uint8Array(Math.ceil(width/step)*Math.ceil(height/step)*3);let j=0;
 for(let y=0;y<height;y+=step)for(let x=0;x<width;x+=step){const i=(y*width+x)*4;out[j++]=rgba[i];out[j++]=rgba[i+1];out[j++]=rgba[i+2];}
 return {step,rgb:out};
}
export function compareRgb17(raw,decoded){
 if(raw.length!==decoded.length||!raw.length)throw Error('Decoded frame size mismatch');let abs=0,sq=0;
 for(let i=0;i<raw.length;i++){const d=raw[i]-decoded[i];abs+=Math.abs(d);sq+=d*d;}
 const mse=sq/raw.length;return {psnr:mse===0?100:10*Math.log10(65025/mse),mae:abs/raw.length};
}
export async function validateMp417(blob,refs,width,height,fps,signal,{InputClass=Input,BlobSourceClass=BlobSource,CanvasSinkClass=CanvasSink,timeoutMs=60000}={}){
 let input,timeout,abort;const start=performance.now();const result={ok:false,scope:'Five decoded MP4 frames vs corresponding pre-encode RGB samples; deterministic spatial stride, PSNR and MAE, not full-frame/full-video or perceptual quality proof.',samples:[]};
 try{
  if(signal?.aborted)throw Error('Cancelled');
  input=new InputClass({source:new BlobSourceClass(blob),formats:[MP4]});
  const task=(async()=>{const track=await input.getPrimaryVideoTrack();if(!track)throw Error('Missing video track');result.codec=await track.getCodec();result.codedWidth=await track.getCodedWidth();result.codedHeight=await track.getCodedHeight();result.width=await track.getDisplayWidth();result.height=await track.getDisplayHeight();result.codecParameter=await track.getCodecParameterString();if(result.codec!=='avc'||result.width!==width||result.height!==height)throw Error('Unexpected encoded video format');
   const sink=new CanvasSinkClass(track,{width,height,fit:'fill',poolSize:1});let i=0;
   for await(const frame of sink.canvasesAtTimestamps(refs.map(r=>r.time+.5/fps))){if(signal?.aborted)throw Error('Cancelled');const ref=refs[i++];if(!frame||!ref||Math.abs(frame.timestamp-ref.time)>=.0015||Math.abs(frame.duration-1/fps)>=.0015)throw Error('Decoded sample timestamp/duration mismatch');
    const ctx=frame.canvas.getContext('2d');if(!ctx)throw Error('Decoded Canvas2D unavailable');const rgb=sampleRgb17(ctx.getImageData(0,0,width,height).data,width,height);if(rgb.step!==ref.step)throw Error('Sample stride mismatch');result.samples.push({frame:ref.frame,timestamp:frame.timestamp,duration:frame.duration,step:rgb.step,channels:rgb.rgb.length,...compareRgb17(ref.rgb,rgb.rgb)});
   }if(i!==refs.length||i!==5)throw Error('Decoded sample count mismatch');result.ok=true;
  })();
  await Promise.race([task,new Promise((_,reject)=>{timeout=setTimeout(()=>{input?.dispose();reject(Error('Decoded MP4 validation timeout'));},timeoutMs);abort=()=>{input?.dispose();reject(Error('Cancelled'));};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();})]);
 }catch(e){result.ok=false;result.error=String(e?.message||e).slice(0,1000);}finally{clearTimeout(timeout);if(abort)signal?.removeEventListener('abort',abort);input?.dispose();result.elapsedMs=performance.now()-start;}
 return result;
}
