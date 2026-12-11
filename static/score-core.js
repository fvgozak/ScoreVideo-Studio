/* ScoreVideo Local: one deterministic score follower for preview AND MP4 frames. */
(function () {
  'use strict';
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const hex = (s, fallback) => /^#[0-9a-f]{6}$/i.test(s || '') ? s : fallback;
  function lerp(a,b,t) { return a + (b-a)*t; }
  function smooth(t) { t=clamp(t,0,1); return t*t*(3-2*t); }
  function cameraPathSlopes(path,key){
    const n=path.length,slopes=Array(n).fill(0);if(n<2)return slopes;
    const h=[],d=[];
    for(let i=0;i<n-1;i++){h[i]=Math.max(.001,path[i+1].time-path[i].time);d[i]=(path[i+1][key]-path[i][key])/h[i];}
    slopes[0]=d[0];slopes[n-1]=d[n-2];
    for(let i=1;i<n-1;i++){
      if(d[i-1]*d[i]<=0){slopes[i]=0;continue;}
      const w1=2*h[i]+h[i-1],w2=h[i]+2*h[i-1];
      slopes[i]=(w1+w2)/(w1/d[i-1]+w2/d[i]);
    }
    return slopes;
  }
  function prepareCameraPath(path){
    for(const [key,slope] of [['x','vx'],['y','vy'],['zoom','vz']]){
      const values=cameraPathSlopes(path,key);path.forEach((point,i)=>point[slope]=values[i]);
    }
    return path;
  }
  function sampleCameraPath(path,time){
    if(!path?.length)return null;if(time<=path[0].time)return path[0];if(time>=path.at(-1).time)return path.at(-1);
    let lo=0,hi=path.length-1;
    while(lo+1<hi){const mid=(lo+hi)>>>1;if(path[mid].time<=time)lo=mid;else hi=mid;}
    const a=path[lo],b=path[hi],dt=Math.max(.001,b.time-a.time),u=clamp((time-a.time)/dt,0,1),u2=u*u,u3=u2*u;
    const value=(key,leftSlope,rightSlope)=>{
      const m0=a[leftSlope]*dt,m1=b[rightSlope]*dt;
      return (2*u3-3*u2+1)*a[key]+(u3-2*u2+u)*m0+(-2*u3+3*u2)*b[key]+(u3-u2)*m1;
    };
    return {time,x:value('x','vx','vx'),y:value('y','vy','vy'),zoom:value('zoom','vz','vz')};
  }
  function pickNoteheadForChord(gn,graphical,node,candidates){
    const heads=[...(node.querySelectorAll?.('.vf-notehead')||[])];
    if(heads.length<2)return candidates;
    const seen=new Set(),peers=[];
    for(const other of graphical){
      if(other?.getSVGGElement?.()!==node||!Number.isFinite(Number(other?.sourceNote?.halfTone)))continue;
      const key=other.sourceNote||other;
      if(seen.has(key))continue;
      seen.add(key);peers.push(other);
    }
    peers.sort((a,b)=>Number(b.sourceNote.halfTone)-Number(a.sourceNote.halfTone));
    heads.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top||
      a.getBoundingClientRect().left-b.getBoundingClientRect().left);
    const index=peers.indexOf(gn);
    return index>=0&&index<heads.length?[heads[index]]:candidates;
  }

  class ScoreFollower {
    constructor({container,viewport,stageRoot=null,tempoMap,noteEvents=[],scoreAlignment=null,tieContinuations=[],staffGroups=[],cameraPoints=[],sync=null,offsetSec=0,zoom=.9,effects={},scrollMode='vertical'}) {
      this.container=container;
      this.viewport=viewport;
      this.stageRoot=stageRoot||viewport;
      this.cameraSpace=container?.parentElement||null;
      this.cameraSpacer=this.cameraSpace?.querySelector('.score-camera-spacer');
      this.cameraBaseWidth=0;this.cameraBaseHeight=0;this.cameraScale=1;this.cameraPointsRaw=Array.isArray(cameraPoints)?cameraPoints:[];this.cameraPoints=[];this.cameraShots=[];
      this.tempoMap=tempoMap;
      this.scoreAlignment=scoreAlignment;
      this.staffGroups=Array.isArray(staffGroups)?staffGroups:[];
      this.instrumentGroups=[];
      this.scoreAnchors=Array.isArray(scoreAlignment?.anchors)?scoreAlignment.anchors:[];
      this.scoreNoteMatches=new Map();
      this.scoreNoteMatchesSource=scoreAlignment?.note_matches||[];
      this.tieLinksSource=Array.isArray(tieContinuations)?tieContinuations:[];
      this.tieLinks=new Map();
      this.scoreOrigins=new Map();
      for(const hit of this.scoreNoteMatchesSource){
        const key=`${Number(hit.beat).toFixed(6)}:${hit.pitch}`;
        if(!this.scoreOrigins.has(key))this.scoreOrigins.set(key,hit);
      }
      for(const hit of (scoreAlignment?.note_matches||[])){
        const key=`${Number(hit.beat).toFixed(6)}:${hit.pitch}`;
        if(!this.scoreNoteMatches.has(key))this.scoreNoteMatches.set(key,[]);
        this.scoreNoteMatches.get(key).push(hit);
      }
      // MIDI event beats can diverge from MusicXML beats after a fermata.
      // Each score timestamp is therefore mapped to a matched MIDI note-on,
      // not inferred from tempo_map alone.
      // Pitch is MIDI note number 0..127.
      this.noteEvents=(Array.isArray(noteEvents)?noteEvents:[])
        .filter(n=>Number.isFinite(n.beat)&&Number.isInteger(n.pitch)&&Number.isInteger(n.velocity))
        .sort((a,b)=>a.beat-b.beat);
      const velocities=this.noteEvents.map(e=>e.velocity);
      this.velocityRange=velocities.length?{min:Math.min(...velocities.slice(0,10000)),max:Math.max(...velocities.slice(0,10000))}:{min:1,max:127};
      if(velocities.length>10000){for(const v of velocities.slice(10000)){this.velocityRange.min=Math.min(v,this.velocityRange.min);this.velocityRange.max=Math.max(v,this.velocityRange.max);}}
      // Pitch-indexed attacks make MusicXML-to-MIDI mapping scalable for long pieces.
      this.eventsByPitch=new Map();
      for(const e of this.noteEvents){
        if(!this.eventsByPitch.has(e.pitch))this.eventsByPitch.set(e.pitch,[]);
        this.eventsByPitch.get(e.pitch).push(e);
      }
      for(const arr of this.eventsByPitch.values())arr.sort((a,b)=>
        (a.second??this.beatToSeconds(a.beat))-(b.second??this.beatToSeconds(b.beat)));
      this.sync=sync;
      this.offsetSec=Number(offsetSec)||0;
      this.zoom=zoom;
      this.effects={paper:'#fffdf6',ink:'#181b22',staff:'#323a43',accent:'#2ec9d3',glow:'#68ddfa',cursor:'#2ec9d3',cursorVisible:true,cursorMotion:'smooth',texture:'none',backgroundUrl:'',backgroundOpacity:.5,backgroundFit:'cover',backgroundPositionX:50,backgroundPositionY:50,scorePositionX:38,scorePositionY:0,inverted:false,glitter:false,sparkle:true,velocityReactive:true,noteMotion:true,drawScore:false,minimalMode:false,motionStrength:1,...effects};
      this.scrollMode=scrollMode;this.cameraMode='follow';
      this.osmd=null;
      this.timestamps=[]; this.beats=[]; this.audioTimestamps=[]; this.lines=[]; this.positions=[]; this.measureStarts=[];
      this.index=0; this.activeNodes=[]; this.noteTriggers=[]; this.tieContinuations=[];
      this.activeTime=-1; this.overlay=null; this.glitterLayer=null;
      this.drawItems=[];this.drawSystems=[];this.drawCompleteCount=0;this.drawingActive=false;this.lastSeekTime=0;
      this.drawRevision=0;
    }
    beatToSeconds(beat) {
      let lo=0, hi=this.tempoMap.length-1;
      while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(this.tempoMap[mid].beat<=beat)lo=mid;else hi=mid-1;}
      const p=this.tempoMap[lo];
      return p.second+(beat-p.beat)*p.tempo_us/1e6;
    }
    scoreBeatToMidi(beat){
      const anchors=this.scoreAnchors;
      if(!anchors.length)return this.beatToSeconds(beat);
      let lo=0,hi=anchors.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(anchors[mid].beat<beat)lo=mid+1;else hi=mid;}
      if(lo<anchors.length&&Math.abs(anchors[lo].beat-beat)<1e-5)return anchors[lo].second;
      const tempoSecPerBeat=(()=>{
        const map=this.tempoMap||[];
        return map.length?Math.max(.04,(map[0].tempo_us||500000)/1e6):.5;
      })();
      if(lo===0){
        const a=anchors[0],b=anchors[1];
        const slope=b&&b.beat>a.beat?(b.second-a.second)/(b.beat-a.beat):tempoSecPerBeat;
        return Math.max(0,a.second+(beat-a.beat)*Math.max(.05,slope));
      }
      if(lo===anchors.length){
        const b=anchors.at(-1),a=anchors.at(-2);
        const slope=a&&b.beat>a.beat?(b.second-a.second)/(b.beat-a.beat):tempoSecPerBeat;
        return b.second+(beat-b.beat)*Math.max(.05,slope);
      }
      const a=anchors[lo-1],b=anchors[lo];
      return a.second+(b.second-a.second)*(beat-a.beat)/(b.beat-a.beat);
    }
    midiToAudio(midiSeconds) {
      const anchors=this.sync?.anchors;
      if(!Array.isArray(anchors)||anchors.length<2) return midiSeconds+this.offsetSec;
      let lo=0,hi=anchors.length-1;
      while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(anchors[mid].midi<=midiSeconds)lo=mid;else hi=mid-1;}
      const i=Math.min(lo,anchors.length-2);
      const a=anchors[i], b=anchors[i+1];
      return lerp(a.audio,b.audio,(midiSeconds-a.midi)/(b.midi-a.midi))+this.offsetSec;
    }
    // At matching score beats, prioritize the pitch-specific velocity. If a
    // transposing instrument or enharmonic spelling prevents matching, use the
    // median velocity of notes attacking on the same beat.
    getVelocity(beat,pitch=null) {
      if(!this.noteEvents.length) return 78; // For older projects without note events.
      const events=this.noteEvents;
      const margin=.18; // Less than a 16th-note step. Allows small MIDI humanization.
      let lo=0,hi=events.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(events[mid].beat<beat-margin)lo=mid+1;else hi=mid;}
      const candidates=[];
      for(let i=lo;i<events.length&&events[i].beat<=beat+margin;i++)candidates.push(events[i]);
      if(!candidates.length)return null; // Do not animate rests or non-attacks.
      const matching=Number.isInteger(pitch)?candidates.filter(e=>e.pitch===pitch):[];
      if(matching.length){matching.sort((a,b)=>Math.abs(a.beat-beat)-Math.abs(b.beat-beat));return matching[0].velocity;}
      // If the pitch is unknown/transposed, choose the median velocity from
      // the nearest chord, not an arbitrarily distant pitch.
      const minDistance=Math.min(...candidates.map(e=>Math.abs(e.beat-beat)));
      const chord=candidates.filter(e=>Math.abs(e.beat-beat)<=minDistance+.025)
        .map(e=>e.velocity).sort((a,b)=>a-b);
      return chord[Math.floor(chord.length/2)];
    }
    // A chord engraved at the same MusicXML timestamp can have staggered
    // MIDI note-on events (rolled chords/arpeggiando). Match each SVG notehead
    // by pitch and NEAREST MIDI attack, not by the single score cursor time.
    // Reusing an attack is prohibited, so repeated same-pitch notes remain distinct.
    matchAttack(beat, pitch, used, events=this.noteEvents){
      if(!Number.isInteger(pitch)||!events.length)return null;
      const target=this.beatToSeconds(beat);
      const pool=events===this.noteEvents?(this.eventsByPitch.get(pitch)||[]):events.filter(e=>e.pitch===pitch);
      const when=e=>Number.isFinite(e.second)?e.second:this.beatToSeconds(e.beat);
      let lo=0,hi=pool.length;
      while(lo<hi){const m=(lo+hi)>>>1;if(when(pool[m])<target-.85)lo=m+1;else hi=m;}
      let best=null,bestDiff=Infinity;
      for(let i=lo;i<pool.length;i++){
        const e=pool[i],tm=when(e);
        if(tm>target+.85)break;
        const diff=Math.abs(tm-target);
        if(!used.has(e)&&diff<bestDiff){best=e;bestDiff=diff;}
      }
      if(!best)return null;
      used.add(best);
      return best;
    }
    // Compute a camera target from measured score coordinates, interpolating
    // between time-stamped cursor locations (not jumping bar-by-bar).
    static cameraX(t,positions,viewportWidth,contentWidth,anchor=.38){
      if(!positions.length)return 0;
      let lo=0,hi=positions.length;
      while(lo<hi){const m=(lo+hi)>>>1;if(positions[m].audio<=t)lo=m+1;else hi=m;}
      const i=clamp(lo-1,0,positions.length-1),a=positions[i],b=positions[Math.min(i+1,positions.length-1)];
      const x=b.audio>a.audio?lerp(a.x,b.x,clamp((t-a.audio)/(b.audio-a.audio),0,1)):a.x;
      return clamp(x-viewportWidth*anchor,0,Math.max(0,contentWidth-viewportWidth));
    }
    // Deterministic playback cursor, evaluated at the same audio time in
    // the editor and the MP4 renderer. No CSS timers or requestAnimationFrame
    // interpolation that would make the rendered frames differ.
    static cursorAt(t,positions,mode='smooth'){
      if(!Array.isArray(positions)||positions.length===0)return null;
      let lo=0,hi=positions.length;
      while(lo<hi){const m=(lo+hi)>>>1;if(positions[m].audio<=t+1e-7)lo=m+1;else hi=m;}
      const i=clamp(lo-1,0,positions.length-1);
      const a=positions[i],b=positions[Math.min(i+1,positions.length-1)];
      const current={x:a.x,y:a.y,height:a.height||120};
      if(mode!=='smooth'||a===b||!Number.isFinite(a.audio)||!Number.isFinite(b.audio))return current;
      const dt=b.audio-a.audio;
      // Do not glide diagonally or backwards into the next engraved system.
      const sameSystem=Math.abs(b.y-a.y)<Math.max(24,Math.min(a.height||120,b.height||120)*.4)
        && b.x>=a.x-6;
      if(!sameSystem||dt<=1e-5)return current;
      // Hold on a sustained tone/fermata, then travel into the next attack.
      const travel=Math.min(.32,dt*.70);
      const p=smooth((t-(b.audio-travel))/Math.max(1e-5,travel));
      return {x:lerp(a.x,b.x,p),y:lerp(a.y,b.y,p),
        height:lerp(a.height||120,b.height||120,p)};
    }
    // Keep the output stable when exporting individual frames out of order.
    static dynamics(velocity,time,options={}){
      const strength=clamp(Number(options.motionStrength ?? 1),0,2);
      const v=options.velocityReactive===false?78:clamp(Number(velocity)||78,1,127);
      const expressive=Math.pow(v/127,1.4);
      const life=.54+.40*expressive;
      if(time<0||time>=life||strength===0)return {alive:false,opacity:0,dy:0,dx:0,scale:1,radius:0,velocity:v,intensity:0,energy:0};
      const fade=Math.pow(1-time/life,1.72);
      const attack=1-Math.exp(-time*55);
      const intensity=(.16+.84*expressive)*strength;
      const energy=fade*attack;
      // A soft note breathes while a hard accent gently rebounds.
      const bounce=Math.exp(-time*11)*Math.sin(time*25);
      return {alive:true,opacity:clamp((.20+.75*intensity)*energy,0,1),
        dy:-3.3*intensity*energy-1.3*intensity*bounce,
        dx:.65*intensity*bounce,
        scale:1+.105*intensity*energy+.028*intensity*bounce,
        radius:16+28*intensity,velocity:v,intensity,energy,life,progress:time/life};
    }
    setOffset(sec){this.offsetSec=Number(sec)||0;this.rebuildAudioAxis();}
    setSync(sync){this.sync=sync;this.rebuildAudioAxis();}
    // The hand belongs to a *staff*, not a screen Y coordinate. The same
    // staff remains the same hand when the score switches to the next system.
    // Prefer OSMD's piano-specific metadata; for two-staff instruments use
    // stable per-instrument staff IDs, never a global vertical median.
    static assignHands(events){
      const byInstrument=new Map();
      for(const e of events){
        const instrument=e.instrumentRef||'__default_instrument__';
        if(!byInstrument.has(instrument))byInstrument.set(instrument,new Set());
        if(Number.isFinite(e.staffId))byInstrument.get(instrument).add(e.staffId);
      }
      const ordered=new Map([...byInstrument].map(([key,ids])=>[key,[...ids].sort((a,b)=>a-b)]));
      for(const e of events){
        if(e.handHint==='upper'||e.handHint==='lower'){e.hand=e.handHint;continue;}
        const staves=ordered.get(e.instrumentRef||'__default_instrument__')||[];
        if(Number.isFinite(e.staffId)&&staves.length>=2){
          e.hand=e.staffId===staves[0]?'upper':'lower';
        }else if(Number.isFinite(e.staffId)){
          e.hand='upper';
        }else{
          // A malformed score with missing staff data: never let changing
          // screen position swap the two fixed light colors mid-piece.
          e.hand='upper';
        }
      }
      return events;
    }
    rebuildAudioAxis(){
      window.ScoreImpactShakeV20531?.invalidate(this);
      window.ScoreMelodyTrackingV2054?.invalidate(this);
      window.ScoreCameraContinuityV2051?.invalidate(this);
      window.ScoreSmoothCameraV202?.invalidate(this); // SCOREMOTION_SMOOTH_CAMERA_V202
      this.audioTimestamps=this.timestamps.map(t=>this.midiToAudio(t));
      this.lines.forEach(l=>l.audio=this.midiToAudio(l.midi));
      this.positions.forEach(p=>p.audio=this.midiToAudio(p.midi));
      this.noteTriggers.forEach(n=>{
        n.audio=this.midiToAudio(n.midi);
        n.endAudio=this.midiToAudio(Number.isFinite(n.midiEnd)?n.midiEnd:n.midi+.12);
      });
      this.tieContinuations.forEach(n=>{n.audio=this.midiToAudio(n.midi);n.endAudio=this.midiToAudio(n.midiEnd);});
      this.tieContinuations.sort((a,b)=>a.audio-b.audio);
      this.longestTie=Math.max(0,...this.tieContinuations.slice(0,10000).map(n=>n.endAudio-n.audio));
      if(this.tieContinuations.length>10000){for(const tie of this.tieContinuations.slice(10000))this.longestTie=Math.max(this.longestTie,tie.endAudio-tie.audio);}
      this.noteTriggers.sort((a,b)=>a.audio-b.audio);
      this.longestTrigger=Math.max(.12,...this.noteTriggers.slice(0,10000).map(n=>n.endAudio-n.audio));
      if(this.noteTriggers.length>10000){for(const note of this.noteTriggers.slice(10000))this.longestTrigger=Math.max(this.longestTrigger,note.endAudio-note.audio);}
      this.measureStarts.forEach(m=>m.audio=this.midiToAudio(m.midi));
      ScoreFollower.assignHands(this.noteTriggers);
      this.rebuildTrillLightAxis();
      this.prepareCameraAccents();
      this.resolveCameraPoints();
      this.bindCameraPointTargets();
    }
    // VexFlow/OSMD engrave each staff as many independent horizontal paths,
    // often one path per measure. Length alone is NOT a reliable discriminator:
    // short measures must retain their five staff lines before any notes play.
    static isStaffPrimitive(el,rect,css){
      if(!el?.matches?.('path,line,polyline'))return false;
      if(el.closest?.('defs,clipPath,mask,marker,pattern,symbol,filter'))return false;
      if(el.closest?.('.vf-ledgers,.vf-stem,.vf-beam,.vf-curve,.vf-slur,.vf-tie,.vf-tuplet'))return false;
      const parent=el.parentElement;
      // SCOREMOTION_OSMD_FIT_V1: 2.3.x staff strokes live in vf-stave.
      if(!parent?.classList?.contains('vf-measure')&&!parent?.classList?.contains('vf-stave'))return false;
      if(el.hasAttribute?.('data-engraving-staff'))return true;
      // A staff line is a near-zero-height stroke contained directly in a
      // VexFlow measure (under the staffline group). Slurs/ledger lines are
      // inside their own semantic groups and must be revealed with notation.
      const width=rect.width,height=rect.height;
      return width>=6&&height<=3&&height<=width*.08&&css.fill==='none'&&css.stroke!=='none';
    }
    prepareDrawing(){
      this.drawItems=[];
      const rows=new Map();
      for(const note of this.noteTriggers){
        const key=note.systemKey??0;
        if(!rows.has(key))rows.set(key,{key,ys:[],times:[]});
        if(Number.isFinite(note.noteY))rows.get(key).ys.push(note.noteY);
        rows.get(key).times.push(note.audio);
      }
      const systems=[...rows.values()].map(row=>({key:row.key,
        y:row.ys.reduce((a,b)=>a+b,0)/Math.max(1,row.ys.length),
        first:Math.min(...row.times),last:Math.max(...row.times),lines:[],items:[]}));
      const svgs=[...this.container.querySelectorAll('svg')];
      const viewportWidth=this.viewport.clientWidth||1000;
      const scale=(this.viewport.getBoundingClientRect().width/viewportWidth||1)*(this.cameraScale||1);
      const containerBox=this.container.getBoundingClientRect();
      // Classify *every* sheet SVG, including subsequent pages. Previously
      // only the first SVG was tagged, leaving stray notes permanently visible.
      // Every paintable glyph is either a staff stroke or a draw item: no
      // distance-to-nearest-note exclusion may let a beam/slur/text leak early.
      for(const svg of svgs){
        const graphicSelector='path,line,polyline,polygon,rect,circle,ellipse,text,use';
        for(const el of svg.querySelectorAll(graphicSelector)){
          if(el.closest('defs,clipPath,mask,marker,pattern,symbol,filter'))continue;
          el.removeAttribute('data-score-draw-item');el.removeAttribute('data-score-staff-line');
          let rect;try{rect=el.getBoundingClientRect();}catch(_){continue;}
          const css=getComputedStyle(el);
          if(css.display==='none'||css.visibility==='hidden'||(css.stroke==='none'&&css.fill==='none'))continue;
          // An SVG path can have a zero-height bounding box (staff/stem).
          // Empty <use> placeholders are skipped, not treated as visible glyphs.
          if(!rect.width&&!rect.height)continue;
          const y=(rect.top+rect.height*.5-containerBox.top)/scale;
          let nearest=null,distance=Infinity;
          for(const system of systems){const next=Math.abs(system.y-y);if(next<distance){distance=next;nearest=system;}}
          const staff=ScoreFollower.isStaffPrimitive(el,rect,css);
          if(staff){
            el.setAttribute('data-score-staff-line','');
            if(nearest)nearest.lines.push({el,
              originalClipPath:el.style.clipPath||'',originalWebkitClipPath:el.style.webkitClipPath||''});
            continue;
          }
          el.setAttribute('data-score-draw-item','');
          if(!nearest)continue; // Even an unmatched glyph is hidden in staff-only raster.
          const left=(rect.left-containerBox.left)/scale;
          const right=(rect.right-containerBox.left)/scale;
          nearest.items.push({el,left,right,revealed:false,drawProgress:0,
            originalClipPath:el.style.clipPath||'',originalWebkitClipPath:el.style.webkitClipPath||''});
        }
      }
      for(const system of systems){
        system.items.sort((a,b)=>a.right-b.right);
        system.minLeft=system.items.length?Math.min(...system.items.map(item=>item.left)):0;
        system.maxRight=system.items.length?Math.max(...system.items.map(item=>item.right)):0;
        system.revealRight=system.minLeft-1;
        this.drawItems.push(...system.items);
      }
      this.drawSystems=systems;
    }
    setDrawClip(item,progress){
      const right=`${(100-(Math.max(0,Math.min(1,progress))*100)).toFixed(2)}%`;
      item.el.style.clipPath=`inset(0 ${right} 0 0)`;
      item.el.style.webkitClipPath=`inset(0 ${right} 0 0)`;
    }
    activateDrawing(){
      for(const item of this.drawItems){this.setDrawClip(item,0);item.revealed=false;item.drawProgress=0;}
      for(const system of this.drawSystems){
        system.revealRight=(system.minLeft??0)-1;
        for(const line of system.lines)this.setDrawClip(line,1);
      }
      this.drawCompleteCount=0;this.drawingActive=true;this.drawRevision++;
      this.updateDrawing(this.lastSeekTime);
    }
    deactivateDrawing(){
      for(const item of this.drawItems){item.el.style.clipPath=item.originalClipPath;item.el.style.webkitClipPath=item.originalWebkitClipPath;item.revealed=false;item.drawProgress=0;}
      for(const system of this.drawSystems){
        system.revealRight=(system.minLeft??0)-1;
        for(const line of system.lines){line.el.style.clipPath=line.originalClipPath;line.el.style.webkitClipPath=line.originalWebkitClipPath;}
      }
      this.drawCompleteCount=0;this.drawingActive=false;this.drawRevision++;
    }
    // Editor-only preview state. Restoring clips before rebuilding is essential:
    // otherwise a partial reveal becomes a permanent original clip on re-entry.
    refreshScoreEditorDrawing(){
      if(this.scoreEditorDrawingPreview||!this.effects.drawScore||!this.scoreEditorNeedsDrawingRebuild)return false;
      if(this.drawingActive)this.deactivateDrawing();
      this.prepareDrawing();this.scoreEditorNeedsDrawingRebuild=false;
      this.updateDrawing(this.lastSeekTime);return true;
    }
    setScoreEditorDrawingPreview(value){
      const next=!!value;if(!!this.scoreEditorDrawingPreview===next)return false;
      this.scoreEditorDrawingPreview=next;
      if(next){if(this.drawingActive)this.deactivateDrawing();}
      else if(!this.refreshScoreEditorDrawing())this.updateDrawing(this.lastSeekTime);
      return true;
    }
    updateDrawing(time){
      if(this.scoreEditorDrawingPreview||!this.effects.drawScore){if(this.drawingActive)this.deactivateDrawing();return;}
      if(!this.drawingActive)this.activateDrawing();
      const cursor=ScoreFollower.cursorAt(time,this.positions,this.effects.cursorMotion);
      const offsetLeft=this.container.offsetLeft||0;
      const offsetTop=(this.container.offsetTop||0)+(this.scoreVerticalLayout?.offset||0);
      let currentIndex=0;
      if(cursor&&Number.isFinite(cursor.y)&&this.drawSystems.length){
        const cursorY=cursor.y-offsetTop;
        let nearest=Infinity;
        for(let i=0;i<this.drawSystems.length;i++){
          const distance=Math.abs(this.drawSystems[i].y-cursorY);
          if(distance<nearest){nearest=distance;currentIndex=i;}
        }
      }
      let changed=false;
      for(let i=0;i<this.drawSystems.length;i++){
        const system=this.drawSystems[i];
        // Use the visible score cursor's row, not MIDI attack-time ranges.
        // A rest or a sync gap at a system boundary must not strand the draw
        // animation on the preceding row.
        // There is no following cursor position after the final attack to
        // carry the reveal past the last notehead/stem. Complete the last
        // system when its final MIDI attack sounds so its final symbols never
        // remain clipped for the rest of the video.
        const finalAttackReached=i===this.drawSystems.length-1&&time>=system.last-1e-4;
        const state=i<currentIndex||finalAttackReached?1:i===currentIndex?2:0;
        const cursorX=state===2&&cursor?cursor.x-offsetLeft:NaN;
        let revealRight=system.minLeft-1;
        if(state===1)revealRight=system.maxRight+1;
        else if(state===2&&Number.isFinite(cursorX))revealRight=cursorX+1;
        if(Math.abs((system.revealRight??0)-revealRight)>.25){system.revealRight=revealRight;changed=true;}
        for(const item of system.items){
          let progress=0;
          if(state===1)progress=1;
          else if(state===2&&Number.isFinite(cursorX)){
            const span=Math.max(1,item.right-item.left);
            progress=(cursorX-item.left)/span;
          }
          progress=Math.max(0,Math.min(1,progress));
          const reveal=progress>=.999;
          if(Math.abs((item.drawProgress??0)-progress)>.01||item.revealed!==reveal){
            this.setDrawClip(item,progress);item.drawProgress=progress;item.revealed=reveal;changed=true;
          }
        }
      }
      if(changed)this.drawRevision++;
    }
    colors(){
      const p=hex(this.effects.paper,'#fffdf6');
      const i=hex(this.effects.ink,'#181b22');
      return {paper:this.effects.inverted?i:p, ink:this.effects.inverted?p:i, staff:this.effects.inverted?p:hex(this.effects.staff,'#323a43'), accent:hex(this.effects.accent,'#2ec9d3'), glow:hex(this.effects.glow,'#68ddfa'), cursor:hex(this.effects.cursor,'#2ec9d3')};
    }
    buildEffectLayers(){
      this.container.style.position='relative';
      const background=document.createElement('div');background.className='score-background';
      const photo=document.createElement('div');photo.className='score-photo';background.appendChild(photo);
      // The retired background-pattern layer is no longer created.
      this.stageRoot.prepend(background);
      this.bgLayer=background;this.photoLayer=photo;
      const overlay=document.createElement('div');
      overlay.className='score-notes-overlay';
      this.container.appendChild(overlay);
      this.overlay=overlay;
      const playbackCursor=document.createElement('div');
      playbackCursor.className='score-playback-cursor';
      playbackCursor.setAttribute('aria-hidden','true');
      this.container.appendChild(playbackCursor);
      this.playbackCursor=playbackCursor;
      const ambient=document.createElement('div');
      ambient.className='score-glitter-overlay';
      this.stageRoot.appendChild(ambient);
      this.glitterLayer=ambient;
    }
    setEffects(effects){
      const wasDrawing=this.effects.drawScore;
      this.effects={...this.effects,...effects};
      if(this.drawItems.length){
        if(this.effects.drawScore&&!this.scoreEditorDrawingPreview&&!this.drawingActive)this.activateDrawing();
        else if(!this.effects.drawScore&&wasDrawing&&this.drawingActive)this.deactivateDrawing();
      }
      const {paper,ink,accent,glow,cursor}=this.colors();
      this.viewport.style.backgroundColor=this.stageRoot===this.viewport?paper:'transparent';
      this.stageRoot.style.backgroundColor=paper;
      this.stageRoot.classList.toggle('score-minimal-stage',Boolean(this.effects.minimalMode));
      this.stageRoot.style.setProperty('--minimal-note-base',ink);
      this.container.style.color=ink;
      this.viewport.style.setProperty('--score-accent',accent);
      this.stageRoot.style.setProperty('--score-accent',accent);
      this.viewport.style.setProperty('--score-paper',paper);
      this.stageRoot.style.setProperty('--score-paper',paper);
      this.viewport.style.setProperty('--score-glow',glow);
      this.stageRoot.style.setProperty('--score-glow',glow);
      if(this.bgLayer){
        this.bgLayer.style.backgroundColor=paper;
        // Asset URL is a project-specific same-origin endpoint, not a user URL.
        const url=String(this.effects.backgroundUrl||'');
        this.photoLayer.style.backgroundImage=(url.startsWith('/api/projects/')||url.startsWith('blob:'))?'url('+JSON.stringify(url)+')':'none';
        this.photoLayer.style.backgroundSize=this.effects.backgroundFit==='contain'?'contain':'cover';
        this.photoLayer.style.backgroundPosition=`${clamp(Number(this.effects.backgroundPositionX??50),0,100)}% ${clamp(Number(this.effects.backgroundPositionY??50),0,100)}%`;
        this.photoLayer.style.opacity=String(clamp(Number(this.effects.backgroundOpacity)||0,0,1));
      }
      if(this.glitterLayer)this.glitterLayer.style.display='none';
      if(this.overlay)this.overlay.style.display=this.effects.minimalMode?'none':'';
      // Re-loading OSMD is necessary to recolor the default black engraving;
      // caller reloads on paper/ink/inversion changes. Accent/effects are live.
      if(this.osmd?.cursor?.CursorOptions)this.osmd.cursor.CursorOptions.color=cursor;
      if(this.playbackCursor){
        this.playbackCursor.style.setProperty('--playback-cursor-color',cursor);
        this.playbackCursor.hidden=this.effects.cursorVisible===false;
      }
      // SCOREMOTION_MELODY_BETA_V1
      window.ScoreMelodyHighlight?.annotate?.(this.noteTriggers,this.effects.melodyHighlight);
      if(this.activeNodes.length) this.colorActiveNodes();
    }
    static singleLineRules(rules){
      if(!rules)return;
      // OSMD's default SheetMaximumWidth (often ~32767px) breaks long pieces
      // into a second row even with RenderSingleHorizontalStaffline=true.
      // SVG backend supports greater widths than Canvas; keep all systems on one line.
      rules.SheetMaximumWidth=1000000;
      rules.RenderSingleHorizontalStaffline=true;
      rules.RenderXMeasuresPerLineAkaSystem=0;
      rules.NewSystemAtXMLNewSystemAttribute=false;
      rules.NewSystemAtXMLNewPageAttribute=false;
      rules.NewPageAtXMLNewPageAttribute=false;
      rules.NewPartAndSystemAfterFinalBarline=false;
    }
    static engravingVerticalOffset(viewportHeight,bounds,{centerOverflow=false}={}){
      if(!(viewportHeight>0)||!bounds||!Number.isFinite(bounds.top)||!Number.isFinite(bounds.bottom)
        ||bounds.bottom<=bounds.top)return 0;
      const contentHeight=bounds.bottom-bounds.top;
      const margin=Math.min(18,Math.max(8,viewportHeight*.025));
      // A tall single system is cropped symmetrically; a scrolling page is not.
      if(!centerOverflow&&contentHeight>viewportHeight-2*margin)
        return Math.round(margin-bounds.top);
      return Math.round(viewportHeight*.5-(bounds.top+bounds.bottom)*.5);
    }
    measureEngravingBounds(){
      const svg=this.container?.querySelector?.('svg');
      if(!svg||!this.viewport)return null;
      try{
        const box=svg.getBBox(),matrix=svg.getScreenCTM(),view=this.viewport.getBoundingClientRect();
        if(!matrix||!Number.isFinite(box.y)||!Number.isFinite(box.height)||box.height<=0)return null;
        const top=matrix.b*box.x+matrix.d*box.y+matrix.f;
        const bottom=top+matrix.d*box.height;
        const scale=view.height/(this.viewport.clientHeight||view.height||1);
        return {top:(Math.min(top,bottom)-view.top)/scale,
          bottom:(Math.max(top,bottom)-view.top)/scale};
      }catch(_){return null;}
    }
    centerEngraving(){
      // Page view retains its CSS top padding and vertical scrolling.
      if(this.scrollMode!=='horizontal'){
        this.container.style.marginTop='0px';
        this.scoreVerticalLayout=null;
        return;
      }
      // Undo the previous offset before measuring; repeated loads must not drift.
      this.container.style.marginTop='0px';
      const bounds=this.measureEngravingBounds();
      const userOffset=Number.isFinite(Number(this.effects.scoreTopPadding))
        ?Math.max(0,Number(this.effects.scoreTopPadding)):0;
      const autoOffset=ScoreFollower.engravingVerticalOffset(this.viewport.clientHeight,bounds,
        {centerOverflow:true});
      const offset=autoOffset+userOffset;
      this.container.style.marginTop=`${offset}px`;
      this.scoreVerticalLayout={bounds,autoOffset,userOffset,offset};
    }
    async load(url){
      this.container.style.removeProperty('transform');this.cameraScale=1;
      this.container.style.marginTop='0px';this.scoreVerticalLayout=null;
      if(this.cameraSpacer){this.cameraSpacer.style.width='0px';this.cameraSpacer.style.height='0px';}
      await window.loadOSMD();
      if(!window.opensheetmusicdisplay?.OpenSheetMusicDisplay)throw Error('OSMD 라이브러리를 불러오지 못했습니다.');
      const c=this.colors();
      const scorePosX=clamp(Number(this.effects.scorePositionX??38),0,100);
      const leftPad=16+Math.round((this.viewport.clientWidth||1080)*0.22*(scorePosX/100));
      this.container.style.paddingLeft=`${leftPad}px`;
      const topPad=Number.isFinite(this.effects.scoreTopPadding)?Math.max(0,this.effects.scoreTopPadding):0;
      this.container.style.setProperty('--score-content-top',
        this.scrollMode==='horizontal'?'0px':`${topPad}px`);
      this.container.style.paddingRight='24px';
      this.container.style.paddingBottom='0px';
      // The engraving rules, not a giant HTML container width, control wrapping.
      // Oversizing the DOM used to create unexpected additional lines at high zoom.
      this.container.style.removeProperty('width');
      this.osmd=new opensheetmusicdisplay.OpenSheetMusicDisplay(this.container,{
        backend:'svg', autoResize:false, drawTitle:false, drawComposer:false,followCursor:false,
        renderSingleHorizontalStaffline:this.scrollMode==='horizontal',
        newSystemFromXML:false,newSystemFromNewPageInXML:false,newPageFromXML:false,
        defaultColorMusic:c.staff, defaultColorNotehead:c.ink,defaultColorStem:c.ink,defaultColorRest:c.ink,
        defaultColorLabel:c.ink, defaultColorTitle:c.ink,
        cursorsOptions:[{type:1,color:c.cursor,alpha:.3,follow:false}],
      });
      {
        // SCOREMOTION_BEAM_FIDELITY_V12
        window.ScoreBeamFidelityV12.configure(this.osmd);
        // SCOREMOTION_NOTATION_FIDELITY_V13
        window.ScoreNotationFidelityV13.configure(this.osmd);
        await this.osmd.load(url);
        // SCOREMOTION_LAYOUT_DIRECTOR_V14
        window.ScoreLayoutDirectorV14.configure(this.osmd,this.effects.scoreSpacingPreset);
        window.ScoreNotationFidelityV13.attach(this, url);
        // SCOREMOTION_MUSIC_GLYPH_V11
        window.ScoreMusicGlyphV11.attach(this);
        // SCOREMOTION_OSMD_FIT_V151: native compact SVG; both structures supported.
        if(!this.osmd.EngravingRules || !('SVGMergeSingleChildGroups' in this.osmd.EngravingRules))throw Error('OSMD 2.3.1 compatibility rule missing');
        this.osmd.EngravingRules.SVGMergeSingleChildGroups=true;
      }
      if(this.scrollMode==='horizontal')ScoreFollower.singleLineRules(this.osmd.EngravingRules);
      this.osmd.zoom=this.zoom;
      if(this.osmd.EngravingRules)this.osmd.EngravingRules.StaffLineColor=c.staff;
      if(!window.ScoreMusicFont&&this.effects.notationStyle==="petaluma")throw Error("Music font module missing");
      const renderNotation=()=>{
      if(window.ScoreEditor?.render)window.ScoreEditor.render(this.osmd);else this.osmd.render();
      };
      const renderStyledNotation=()=>{if(window.ScoreMusicFont)window.ScoreMusicFont.render(this.effects.notationStyle,renderNotation);else renderNotation();};
      renderStyledNotation();
      // SCOREMOTION_SPATIAL_LAYOUT_V204: finish native re-engraving before any geometry mapping or editing.
      window.ScoreSpatialLayoutV204.apply(this,renderStyledNotation);
      window.ScoreEngravingStyle?.apply(this.container,this.effects.notationStyle);
      window.ScoreEngravingStyle?.applyStrokes(this.container,this.effects.notationStyle,this.effects.engravingStrokes);
      window.ScoreEngravingStyle?.applyMaterial(this.container,this.effects.engravingMaterial);
      window.ScoreEngravingStyle?.applyLuminous(this.container,this.effects.engravingLuminous,c.glow,this.zoom);
      // A tiny fixed tilt sequence gives the manuscript preset a hand-copied
      // rhythm. It is deterministic, so preview and exported frames agree.
      const tilt=[-4,2,-2,3,-1,1];
      this.container.querySelectorAll('.vf-notehead').forEach((head,index)=>
        head.style.setProperty('--notation-tilt',`${tilt[index%tilt.length]}deg`));
      this.viewport.dataset.scrollMode=this.scrollMode;
      // Some OSMD releases put their wide SVG in a nested div. Force that
      // width into the scrollable layout, so the camera can reach later bars.
      if(this.scrollMode==='horizontal'){
        const svg=this.container.querySelector('svg');
        const width=Number(svg?.getAttribute('width')?.replace('px',''))||svg?.getBoundingClientRect().width||0;
        const finalWidth=Math.max(width,this.viewport.clientWidth*2);
        this.container.style.minWidth=`${Math.ceil(finalWidth+24)}px`;
      }else{this.container.style.removeProperty('min-width');}
      const systems=(this.osmd.GraphicSheet?.MusicPages||this.osmd.graphic?.MusicPages||[])
        .flatMap(p=>p.MusicSystems||[]);
      if(this.scrollMode==='horizontal'&&systems.length>1){
        throw Error(`싱글라인 렌더링이 ${systems.length}개 행으로 분할됐습니다. MusicXML 강제 개행/OSMD 렌더링 제한을 확인해야 합니다.`);
      }
      // Measure the rendered notation before capturing noteheads and cursor geometry.
      if(this.scrollMode==='horizontal')this.centerEngraving();
      this._melodyTrackingBounds=this.scrollMode==='horizontal'?this.measureEngravingBounds():null;
      window.ScoreEditor?.attach(this,url);
      const cursor=this.osmd.cursor;
      cursor.reset();cursor.show();
      this.timestamps=[];this.beats=[];this.lines=[];this.positions=[];this.noteTriggers=[];this.tieContinuations=[];this.measureStarts=[];this.trillLights=null;this.scoreLightEvents=null;
      // Rebuild note queues whenever OSMD is re-rendered (zoom/ink/layout).
      this.scoreNoteMatches=new Map();
      for(const hit of this.scoreNoteMatchesSource){
        const key=`${Number(hit.beat).toFixed(6)}:${hit.pitch}`;
        if(!this.scoreNoteMatches.has(key))this.scoreNoteMatches.set(key,[]);
        this.scoreNoteMatches.get(key).push(hit);
      }
      this.tieLinks=new Map();
      for(const t of this.tieLinksSource){
        const key=`${Number(t.beat).toFixed(6)}:${t.pitch}`;
        if(!this.tieLinks.has(key))this.tieLinks.set(key,[]);
        this.tieLinks.get(key).push(t);
      }
      const usedMidiEvents=new Set();
      const seenGraphical=new Set();
      const scoreKeyCounts=new Map();
      const systemIds=new Map(); // stable IDs for OSMD graphical MusicSystem objects

      this._initialContainerBox=null;
      const viewportRect=this.viewport.getBoundingClientRect();
      this._continuityOriginX=(this.container.getBoundingClientRect().left-viewportRect.left)/(viewportRect.width/this.viewport.clientWidth||1)+this.viewport.scrollLeft;
      let lastY=-Infinity,lastMeasureIndex=null;
      for(let i=0;i<100000 && !cursor.iterator.EndReached;i++){
        const stamp=cursor.iterator.currentTimeStamp;
        let val=Number(stamp?.RealValue);
        if(!Number.isFinite(val))val=Number(stamp?.Numerator)/Number(stamp?.Denominator);
        if(!Number.isFinite(val))break;
        const midiSec=this.scoreBeatToMidi(val*4);
        this.timestamps.push(midiSec);this.beats.push(val*4);
        // OSMD's iterator exposes the actual source measure index. Record
        // bar-start positions, including bars that begin with a rest. For a
        // written pickup or unusual repeat use the first visited timestamp.
        const measureIndex=Number(cursor.iterator.CurrentMeasureIndex);
        if(Number.isInteger(measureIndex)&&measureIndex!==lastMeasureIndex){
          const measure=cursor.iterator.CurrentMeasure;
          const absolute=Number(measure?.AbsoluteTimestamp?.RealValue);
          const firstBeat=Number.isFinite(absolute)&&absolute>=0&&absolute*4<=val*4+1e-5
            ?absolute*4:val*4;
          this.measureStarts.push({index:measureIndex,number:Number(measure?.MeasureNumber)||measureIndex+1,
            midi:this.scoreBeatToMidi(firstBeat),audio:0});
          lastMeasureIndex=measureIndex;
        }
        if(typeof cursor.GNotesUnderCursor==='function'){
          let graphical=[];
          try{graphical=cursor.GNotesUnderCursor()||[];}catch(e){}
          for(const gn of graphical){
            if(typeof gn?.sourceNote?.isRest==='function'?gn.sourceNote.isRest():Boolean(gn?.sourceNote?.isRest))continue;
            const node=gn?.getSVGGElement?.();
            // VexFlow gives all notes in a chord one SVG stavenote group.
            // De-duplicating that group discarded every head after the first.
            const identity=gn?.sourceNote||gn||node;
            if(!(node instanceof Element)||seenGraphical.has(identity))continue;
            seenGraphical.add(identity);
            const ht=Number(gn?.sourceNote?.halfTone);
            // MusicXML halfTone is semitones above C-1 in OSMD (+12 maps to MIDI).
            const pitch=Number.isFinite(ht)?Math.round(ht+12):null;
            const sourceStaff=gn?.sourceNote?.ParentStaff||gn?.parentVoiceEntry?.parentStaffEntry?.parentMeasure?.ParentStaff;
            const group=window.ScoreStaffColors?.resolveStaff(sourceStaff,this.osmd?.Sheet?.Instruments||[],this.staffGroups)||null;
            const shift=this.scoreAlignment?.pitch_mode==='written'?0:
              (window.ScoreStaffColors?.shiftAt(this.staffGroups[group?.part_index],Number(cursor.iterator.CurrentMeasureIndex)||0,group?.staff||1)||0);
            const soundingPitch=Number.isFinite(pitch)?pitch+shift:null;
            const scoreBase=`${(val*4).toFixed(6)}:${pitch}`;
            const scoreOccurrence=scoreKeyCounts.get(scoreBase)||0;scoreKeyCounts.set(scoreBase,scoreOccurrence+1);
            const scoreKey=`${scoreBase}:${scoreOccurrence}`;
            // Use the exact score-to-MIDI pitch mapping. Nearest-in-time
            // lookup is wrong after a fermata or a substantially delayed note.
            const key=`${(val*4).toFixed(6)}:${soundingPitch}`;
            let attack;
            if(this.scoreAlignment){
              const candidates=this.scoreNoteMatches.get(key)||[];
              attack=candidates.shift()||null;
            }else{
              attack=this.matchAttack(val*4,soundingPitch,usedMidiEvents);
            }
            const tieLink=!attack?(this.tieLinks.get(key)||[]).shift():null;
            const origin=tieLink?this.scoreOrigins.get(`${Number(tieLink.origin_beat).toFixed(6)}:${soundingPitch}`):null;
            if(attack||(tieLink&&origin)){
              // OSMD GraphicalNote -> GraphicalVoiceEntry -> GraphicalStaffEntry
              // -> GraphicalMeasure. The staff ID is stable across systems;
              // the MusicSystem object changes at each printed line break.
              const gm=gn?.parentVoiceEntry?.parentStaffEntry?.parentMeasure;
              const staff=gn?.sourceNote?.ParentStaff||gm?.ParentStaff;
              let handHint=null;
              try{
                if(gm?.isPianoRightHand?.())handHint='upper';
                else if(gm?.isPianoLeftHand?.())handHint='lower';
              }catch(_){ /* fall back to stable Staff.Id below */ }
              const staffId=Number(staff?.Id);
              const instrumentRef=staff?.ParentInstrument||null;
              const systemRef=gm?.ParentMusicSystem||gm?.ParentStaffLine?.parentSystem||null;
              const nr=node.getBoundingClientRect?.();
              let noteHeadNodes=[];
              try{noteHeadNodes=gn?.getNoteheadSVGs?.()||[];}catch(_){ /* use SVG markup fallback below */ }
              if(!noteHeadNodes.length){
                try{noteHeadNodes=[...node.querySelectorAll('.vf-notehead,[class*="notehead"]')];}catch(_){ /* old OSMD SVG */ }
              }
              let noteHeadRect=null,noteHeadEl=null;
              // A shared stavenote may contain several notehead elements.
              // Pair each graphical pitch with its own head, top to bottom.
              noteHeadNodes=pickNoteheadForChord(gn,graphical,node,noteHeadNodes);
              for(const head of noteHeadNodes){
                try{const r=head.getBoundingClientRect();if(r.width||r.height){noteHeadRect=r;noteHeadEl=head;break;}}catch(_){ /* skip detached SVG nodes */ }
              }
              const anchorRect=noteHeadRect||nr;
              const scale=viewportRect.width/this.viewport.clientWidth||1;
              const localY=anchorRect&&Number.isFinite(anchorRect.top)?this.viewport.scrollTop+(anchorRect.top-viewportRect.top)/scale+anchorRect.height*.5/scale:null;
              // Anchor lights to OSMD's actual notehead glyph, not the full
              // note group whose bounds also include stems, flags, and beams.
              // Store this geometry once per layout; every export
              // frame can then reuse it without N layout reads per active note.
              const containerBox=this._initialContainerBox||(this._initialContainerBox=this.container.getBoundingClientRect());
              const noteX=anchorRect&&(anchorRect.width||anchorRect.height)?(anchorRect.left+anchorRect.width*.5-containerBox.left)/scale:null;
              const noteY=anchorRect&&(anchorRect.width||anchorRect.height)?(anchorRect.top+anchorRect.height*.5-containerBox.top)/scale:null;
              const systemFallback=Number.isFinite(localY)?`y:${Math.round(localY/220)}`:'unknown';
              const systemToken=systemRef||systemFallback;
              if(!systemIds.has(systemToken))systemIds.set(systemToken,systemIds.size);
              if(attack){
                const midiOn=Number.isFinite(attack.second)?attack.second:this.beatToSeconds(attack.beat);
                const midiEnd=Number(attack.end_second);
                this.noteTriggers.push({el:node,midi:midiOn,
                    midiEnd:Number.isFinite(midiEnd)&&midiEnd>=midiOn?midiEnd:null,
                    velocity:attack.velocity,pitch,soundingPitch,groupKey:group?.key||null,beat:val*4,scoreKey,measure:Number(gm?.MeasureNumber)||measureIndex+1,audio:0,localY,noteX,noteY,headEl:noteHeadEl,
                    staffId:Number.isFinite(staffId)?staffId:null,instrumentRef,handHint,
                    voiceId:gn?.sourceNote?.ParentVoiceEntry?.ParentVoice?.VoiceId??null,
                    systemKey:systemIds.get(systemToken)});
                // OSMD 2.3.1 OrnamentEnum.Trill = 0. A voice-entry ornament
                // is ambiguous for chords, so only use a single written head.
                const voice=gn.sourceNote?.ParentVoiceEntry;
                const length=Number(gn.sourceNote?.Length?.RealValue)*4;
                if(voice?.OrnamentContainer?.GetOrnament===0&&voice.Notes?.length===1&&Number.isFinite(length)&&length>0){
                  this.noteTriggers.at(-1).trillEndBeat=val*4+length;
                }
              }else if(origin){
                const begin=this.scoreBeatToMidi(val*4);
                const end=Number(origin.end_second);
                // A written tied note is a held continuation, never a fresh note-on.
                this.tieContinuations.push({el:node,midi:begin,
                    midiEnd:Number.isFinite(end)?Math.max(begin+.05,end):begin+.65,
                    velocity:origin.velocity,pitch,soundingPitch,groupKey:group?.key||null,beat:val*4,scoreKey,measure:Number(gm?.MeasureNumber)||measureIndex+1,audio:0,endAudio:0,noteX,noteY,headEl:noteHeadEl});
              }
            }
          }
        }
        const r=cursor.cursorElement?.getBoundingClientRect();
        if(r&&Number.isFinite(r.top)){
          const scale=viewportRect.width/this.viewport.clientWidth||1;
          const x=this.viewport.scrollLeft+(r.left-viewportRect.left)/scale;
          const y=this.viewport.scrollTop+(r.top-viewportRect.top)/scale;
          this.positions.push({midi:midiSec,x,y,height:Math.max(1,r.height/scale),audio:0});
          if(y>lastY+32||!this.lines.length){
            this.lines.push({midi:midiSec,y:y,audio:0});
            lastY=y;
          }
        }
        cursor.next();
      }
      if(!this.timestamps.length)throw Error('MusicXML에서 음표 위치를 찾지 못했습니다.');
      cursor.reset();cursor.hide();
      this.attachUnmatchedChordHeads();
      this.buildTrillLights();
      this.index=0;
      this.cameraBaseWidth=Math.max(this.viewport.clientWidth,this.container.scrollWidth,this.cameraSpace?.scrollWidth||0);
      this.cameraBaseHeight=Math.max(this.viewport.clientHeight,this.container.scrollHeight,this.cameraSpace?.scrollHeight||0);
      this.buildEffectLayers();
      this.rebuildAudioAxis();
      this.prepareDrawing();
      await window.ScoreMelodyHighlight?.prepare?.(this.noteTriggers,this.effects.melodyHighlight);
      this.setEffects({});
      window.ScoreMelodyTrackingV2054?.syncUI(this);
      this.seek(0,true);
      return this.timestamps.length;
    }
    // Visual-only expansion of explicitly notated, matched trills. Preserve
    // noteTriggers (alignment, camera points, melody analysis, drawing).
    buildTrillLights(){
      const originals=this.noteTriggers;
      this.trillLights=new Map();
      const trills=originals.filter(n=>Number.isFinite(n.trillEndBeat)&&Number.isInteger(n.soundingPitch)&&n.headEl);
      if(!trills.length)return;
      const when=e=>Number.isFinite(e.second)?e.second:this.beatToSeconds(e.beat);
      const eventKey=(pitch,time)=>`${pitch}:${Math.round(time*1e6)}`;
      const reserved=new Set(originals.map(n=>eventKey(n.soundingPitch,n.midi)));
      const pending=[];
      for(const n of trills){
        const p=n.soundingPitch,end=this.scoreBeatToMidi(n.trillEndBeat),start=n.midi;
        if(!Number.isFinite(end)||end-start<.10)continue;
        const primary=(this.eventsByPitch.get(p)||[]).filter(e=>Math.abs(when(e)-start)<.000002);
        if(primary.length!==1)continue;
        const first=primary[0];
        // Never borrow another MIDI track/channel's ornament attacks.
        const same=e=>e.track===first.track&&e.channel===first.channel;
        const lists=[p,p+1,p+2].map(pitch=>this.eventsByPitch.get(pitch)||[]);
        const pool=[];
        for(const list of lists){let l=0,h=list.length;while(l<h){const m=(l+h)>>>1;if(when(list[m])<=start+1e-6)l=m+1;else h=m;}
          for(let i=l;i<list.length&&when(list[i])<end-1e-6;i++)if(same(list[i]))pool.push(list[i]);}
        pool.sort((a,b)=>when(a)-when(b)||a.pitch-b.pitch);
        // Require a real alternating run, not a held note, same-pitch
        // repetition, or independently mapped neighboring melody.
        const seq=[first];let upper=null;
        for(const e of pool){const last=seq.at(-1),gap=when(e)-when(last);
          if(gap<.025||gap>.45||reserved.has(eventKey(e.pitch,when(e)))||e.pitch===last.pitch)break;
          if(e.pitch!==p){if(upper!==null&&upper!==e.pitch)break;upper=e.pitch;}
          seq.push(e);
        }
        if(seq.length<3||upper===null)continue;
        pending.push({n,seq,end});
      }
      const counts=new Map();for(const {seq} of pending)for(const e of seq.slice(1)){const k=eventKey(e.pitch,when(e));counts.set(k,(counts.get(k)||0)+1);}
      for(const {n,seq,end} of pending){
        if(seq.slice(1).some(e=>counts.get(eventKey(e.pitch,when(e)))>1))continue;
        const pulses=seq.map((e,i)=>{const midi=when(e),next=i+1<seq.length?when(seq[i+1]):null;
          const release=Number.isFinite(e.end_second)?e.end_second:midi+.08;
          return {midi,midiEnd:Math.min(end,next??end,Math.max(midi,release)),velocity:e.velocity,trillPitch:e.pitch,nextMidi:next};});
        this.trillLights.set(n,pulses);
      }
    }
    rebuildTrillLightAxis(){
      if(!this.trillLights?.size){this.scoreLightEvents=null;this.longestLightTrigger=this.longestTrigger;return;}
      const events=[];let longest=.12;
      for(const n of this.noteTriggers){const pulses=this.trillLights.get(n);
        if(!pulses){events.push(n);longest=Math.max(longest,n.endAudio-n.audio);continue;}
        for(const pulse of pulses){
          // Inherit live melody/hand/style metadata from the original head.
          const event=Object.assign(Object.create(n),pulse,{audio:this.midiToAudio(pulse.midi),endAudio:this.midiToAudio(pulse.midiEnd),nextTrillAudio:pulse.nextMidi===null?null:this.midiToAudio(pulse.nextMidi)});
          events.push(event);longest=Math.max(longest,event.endAudio-event.audio);
        }
      }
      events.sort((a,b)=>a.audio-b.audio);this.scoreLightEvents=events;this.longestLightTrigger=longest;
    }
    attachUnmatchedChordHeads(){
      // A few written chord heads may lack an exact MIDI match. Keep the
      // notation visually complete by borrowing the nearest sibling attack
      // in the same shared-stem group; do not create a fake MIDI event.
      const grouped=new Map();
      for(const note of [...this.noteTriggers,...this.tieContinuations]){
        if(!note.el)return;
        if(!grouped.has(note.el))grouped.set(note.el,[]);
        grouped.get(note.el).push(note);
      }
      const containerBox=this._initialContainerBox||this.container.getBoundingClientRect();
      const view=this.viewport.getBoundingClientRect(),scale=view.width/this.viewport.clientWidth||1;
      const attackSet=new Set(this.noteTriggers);
      for(const [group,notes] of grouped){
        const attacks=notes.filter(note=>attackSet.has(note));
        if(!attacks.length)continue;
        const used=new Set(notes.map(note=>note.headEl).filter(Boolean));
        for(const head of group.querySelectorAll('.vf-notehead')){
          if(used.has(head))continue;
          const rect=head.getBoundingClientRect();if(!rect.width&&!rect.height)continue;
          const donor=attacks.reduce((best,note)=>Math.abs((note.headEl?.getBoundingClientRect().top??rect.top)-rect.top)<
            Math.abs((best.headEl?.getBoundingClientRect().top??rect.top)-rect.top)?note:best);
          if(!donor.fallbackHeads)donor.fallbackHeads=[];
          donor.fallbackHeads.push({el:head,noteX:(rect.left+rect.width*.5-containerBox.left)/scale,
            noteY:(rect.top+rect.height*.5-containerBox.top)/scale});
          head.setAttribute('data-score-light-fallback','');
        }
      }
    }
    updatePlaybackCursor(audioSeconds){
      if(!this.playbackCursor)return;
      if(this.effects.cursorVisible===false){this.playbackCursor.hidden=true;return;}
      const p=ScoreFollower.cursorAt(audioSeconds,this.positions,this.effects.cursorMotion);
      if(!p){this.playbackCursor.hidden=true;return;}
      // Position values are measured in score-scroll content coordinates;
      // the cursor DOM node is attached inside the child score container.
      const left=this.container.offsetLeft||0;
      // offsetTop excludes the centering margin used by single-line engraving.
      // The sampled cursor position includes it, so remove it exactly once.
      const top=(this.container.offsetTop||0)+(this.scoreVerticalLayout?.offset||0);
      this.playbackCursor.hidden=false;
      this.playbackCursor.style.left=`${(p.x-left).toFixed(2)}px`;
      this.playbackCursor.style.top=`${(p.y-top).toFixed(2)}px`;
      this.playbackCursor.style.height=`${p.height.toFixed(2)}px`;
      // OSMD's cursor height follows engraving zoom; keep the line and glow
      // proportional too, instead of leaving a fixed-width hairline.
      const width=clamp(3*this.zoom/.9,2,7);
      this.playbackCursor.style.setProperty('--playback-cursor-width',`${width.toFixed(2)}px`);
      this.playbackCursor.style.setProperty('--playback-cursor-glow',`${(7*this.zoom/.9).toFixed(2)}px`);
    }
    findIndex(audioTime){
      const axis=this.audioTimestamps.length?this.audioTimestamps:this.timestamps;
      if(!axis.length)return 0;
      let lo=0,hi=axis.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(axis[mid]<=audioTime+1e-5)lo=mid+1;else hi=mid;}
      return clamp(lo-1,0,axis.length-1);
    }
    seek(audioSeconds,force=false){
      if(!this.osmd)return;
      const target=this.findIndex(audioSeconds);
      this.lastSeekTime=audioSeconds;
      // All note positions were sampled during load. Replaying the native
      // OSMD cursor per frame only introduced hard steps and wasted time.
      this.index=target;
      this.scrollAt(audioSeconds);
      this.updateDrawing(audioSeconds);
      this.updatePlaybackCursor(audioSeconds);
      this.updateNoteEffects(audioSeconds, target!==this._highlightIndex||force);
      this._highlightIndex=target;
      this.updateAmbient(audioSeconds);
    }
    static cameraCursorAt(t,positions){
      if(!positions?.length)return null;
      let lo=0,hi=positions.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(positions[mid].audio<=t+1e-7)lo=mid+1;else hi=mid;}
      const i=clamp(lo-1,0,positions.length-1),a=positions[i],b=positions[Math.min(i+1,positions.length-1)];
      if(a===b||!Number.isFinite(a.audio)||!Number.isFinite(b.audio)||b.audio<=a.audio)return {x:a.x,y:a.y};
      const sameSystem=Math.abs(b.y-a.y)<Math.max(24,Math.min(a.height||120,b.height||120)*.4)&&b.x>=a.x-6;
      if(!sameSystem)return {x:a.x,y:a.y};
      const p=smooth((t-a.audio)/(b.audio-a.audio));
      return {x:lerp(a.x,b.x,p),y:lerp(a.y,b.y,p)};
    }
    resolveCameraPoints(){
      const byKey=new Map();
      for(const note of [...this.noteTriggers,...this.tieContinuations])if(note.scoreKey)byKey.set(note.scoreKey,note);
      this.cameraPoints=this.cameraPointsRaw.map(point=>{
        const note=byKey.get(point.key);if(!note)return null;
        return Number.isFinite(note.noteX)&&Number.isFinite(note.noteY)?{...point,time:note.audio,x:note.noteX,y:note.noteY,beat:note.beat,pitch:note.pitch,measure:note.measure,systemKey:note.systemKey}:null;
      }).filter(Boolean).sort((a,b)=>a.time-b.time);
      window.ScoreMelodyTrackingV2054?.invalidate(this);
      window.ScoreCameraContinuityV2051?.invalidate(this);
      this.buildCameraShots();
    }
    buildCameraShots(){
      const move=.85,returnEase=1.0;
      const rawEvents=this.cameraPoints.map(point=>{
        const timing=Number.isFinite(Number(point.timing))?Number(point.timing):-.6;
        return {...point,startTime:point.time+timing,poseTime:point.time+timing+move};
      }).sort((a,b)=>a.poseTime-b.poseTime);
      const events=[];
      for(const point of rawEvents){
        const chord=events.at(-1);
        if(chord&&Math.abs(point.poseTime-chord.poseTime)<.08){
          chord.zoom=Math.max(Number(chord.zoom)||1.3,Number(point.zoom)||1.3);
          chord.duration=Math.max(Number(chord.duration)||1.6,Number(point.duration)||1.6);
          chord.shake=Math.max(Number(chord.shake)||0,Number(point.shake)||0);
          if(Number(point.pitch)>Number(chord.pitch)){chord.x=point.x;chord.y=point.y;chord.pitch=point.pitch;chord.measure=point.measure;chord.systemKey=point.systemKey;}
        }else events.push({...point});
      }
      const groups=[];
      for(const point of events){
        const group=groups.at(-1),last=group?.at(-1);
        const nextStart=point.poseTime-move;
        const lastReturn=last?last.poseTime+.45+clamp(Number(last.duration)||1.6,.4,5)+returnEase+.18:-Infinity;
        if(last&&nextStart<=lastReturn)group.push(point);
        else groups.push([point]);
      }
      this.cameraShots=groups.map(group=>{
        const first=group[0],last=group.at(-1),path=[];
        const start=first.startTime,base=ScoreFollower.cameraCursorAt(start,this.positions)||{x:first.x,y:first.y};
        const push=(time,x,y,zoom)=>{
          const prev=path.at(-1);
          if(prev&&time<=prev.time+.001){prev.x=x;prev.y=y;prev.zoom=zoom;return;}
          path.push({time,x,y,zoom});
        };
        const pointPoses=[];
        push(start,base.x,base.y,1);
        push(start+Math.min(.18,Math.max(.06,(first.poseTime-start)*.25)),base.x,base.y,1);
        for(const point of group){
          const time=Math.max(point.poseTime,(path.at(-1)?.time||-Infinity)+.06);
          push(time,point.x,point.y,clamp(Number(point.zoom)||1.3,1.05,1.6));
          pointPoses.push({point,time});
        }
        const final=path.at(-1),holdEnd=final.time+.45;
        push(holdEnd,final.x,final.y,final.zoom);
        const returnEnd=holdEnd+clamp(Number(last.duration)||1.6,.4,5);
        const following=ScoreFollower.cameraCursorAt(returnEnd,this.positions)||{x:last.x,y:last.y};
        push(returnEnd,following.x,following.y,1);
        const end=returnEnd+returnEase,followEnd=ScoreFollower.cameraCursorAt(end,this.positions)||following;
        push(end,followEnd.x,followEnd.y,1);
        push(end+.18,followEnd.x,followEnd.y,1);
        const shakes=pointPoses.filter(item=>Number(item.point.shake)>0).map(item=>({time:item.time,amount:clamp(Number(item.point.shake)||0,0,1)}));
        return {start,path:prepareCameraPath(path),end:end+.18,shakes};
      });
    }
    bindCameraPointTargets(){
      const editor=()=>window.ScoreCameraPointEditor;
      for(const note of [...this.noteTriggers,...this.tieContinuations]){
        if(!note.el||!note.scoreKey||note._cameraPointBound)continue;
        note._cameraPointBound=true;
        const head=note.headEl,svg=note.el.ownerSVGElement,ctm=note.el.getScreenCTM?.();
        if(head&&svg?.createSVGPoint&&ctm){
          try{const rect=head.getBoundingClientRect(),point=svg.createSVGPoint();point.x=rect.left+rect.width/2;point.y=rect.top+rect.height/2;const local=point.matrixTransform(ctm.inverse());
            const hit=document.createElementNS('http://www.w3.org/2000/svg','circle'),scale=Math.hypot(ctm.a,ctm.b)||1;
            hit.setAttribute('cx',String(local.x));hit.setAttribute('cy',String(local.y));hit.setAttribute('r',String(13/scale));hit.setAttribute('class','camera-point-hit');note.el.appendChild(hit);
          }catch(_){/* retain the original note group as its click target */}
        }
        note.el.addEventListener('click',event=>{
          const tool=editor();if(!tool?.active?.())return;
          event.preventDefault();event.stopPropagation();
          tool.add({key:note.scoreKey,time:note.audio,beat:note.beat,pitch:note.pitch,measure:note.measure});
        });
        note.el.classList.toggle('camera-point-selectable',Boolean(editor()?.active?.()));
      }
    }
    setCameraPointPicking(active){
      for(const note of [...this.noteTriggers,...this.tieContinuations])note.el?.classList.toggle('camera-point-selectable',Boolean(active));
    }
    setCameraPoints(points){
      this.cameraPointsRaw=Array.isArray(points)?points:[];this.resolveCameraPoints();
    }
    prepareCameraAccents(){
      const groups=[];
      for(const note of this.noteTriggers){
        if(!Number.isFinite(note.audio))continue;
        const last=groups.at(-1);
        if(last&&note.audio-last.time<=.075&&note.systemKey===last.systemKey){last.velocity=Math.max(last.velocity,Number(note.velocity)||0);last.count++;}
        else groups.push({time:note.audio,systemKey:note.systemKey,velocity:Number(note.velocity)||0,count:1});
      }
      if(!groups.length){this.cameraAccents=[];return;}
      const velocities=groups.map(g=>g.velocity).sort((a,b)=>a-b),percentile=velocities[Math.min(velocities.length-1,Math.floor(velocities.length*.86))]||80,median=velocities[Math.floor(velocities.length*.5)]||80;
      const threshold=Math.max(78,percentile),hasVelocityContrast=percentile-median>=6,accents=[];
      for(let i=0;i<groups.length;i++){
        const group=groups[i],prior=groups.slice(Math.max(0,i-8),i).map(g=>g.velocity).sort((a,b)=>a-b),baseline=prior.length?prior[Math.floor(prior.length/2)]:threshold,jump=group.velocity-baseline;
        const loudPeak=hasVelocityContrast&&group.velocity>=threshold,suddenJump=group.velocity>=74&&jump>=24;
        if(!loudPeak&&!suddenJump&&group.count<5)continue;
        const previous=accents.at(-1),intensity=clamp(Math.max(loudPeak?(group.velocity-threshold+16)/42:0,(jump-10)/36,group.count>=5?.72:.4),.4,1);
        if(previous&&group.time-previous.time<1.15){if(intensity>previous.intensity+.12){previous.time=group.time;previous.velocity=group.velocity;previous.intensity=intensity;}continue;}
        accents.push({time:group.time,velocity:group.velocity,intensity});
      }
      this.cameraAccents=accents;
    }
    cameraPulseAt(t){
      const events=this.cameraAccents||[];let lo=0,hi=events.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(events[mid].time<=t)lo=mid+1;else hi=mid;}
      let intensity=0,ageOfPeak=0;
      for(let i=lo-1;i>=0&&t-events[i].time<1.45;i--){const age=t-events[i].time,attack=smooth(age/.18),env=age<.3?attack:1-smooth((age-.3)/1.25),amount=env*events[i].intensity;if(amount>intensity){intensity=amount;ageOfPeak=age;}}
      if(intensity<=.001)return {scale:1,x:0,y:0};
      const attack=smooth(ageOfPeak/.035),shakeEnv=ageOfPeak<.08?attack:1-smooth((ageOfPeak-.08)/.42);
      return {scale:1+intensity*.31,x:Math.sin(ageOfPeak*Math.PI*10.4)*intensity*11*shakeEnv,y:Math.sin(ageOfPeak*Math.PI*12.8+.8)*intensity*7*shakeEnv};
    }
    cameraPointAt(t){
      const follow=ScoreFollower.cameraCursorAt(t,this.positions);
      let lo=0,hi=this.cameraShots.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(this.cameraShots[mid].start<=t)lo=mid+1;else hi=mid;}
      const shot=this.cameraShots[lo-1];if(!shot||t>shot.end)return {scale:1,x:0,y:0,cursor:follow};
      const pose=sampleCameraPath(shot.path,t);if(!pose)return {scale:1,x:0,y:0,cursor:follow};
      let shakeX=0,shakeY=0,shakeWeight=0;
      for(let i=shot.shakes.length-1;i>=0;i--){
        const event=shot.shakes[i],age=t-event.time;if(age<0)continue;if(age>1.35)break;
        const envelope=smooth(age/.24)*(1-smooth((age-.12)/1.23)),phase=age*Math.PI*2*1.25,weight=event.amount*envelope;
        shakeX+=Math.sin(phase)*1.8*weight;shakeY+=Math.sin(phase*1.08+.45)*1.25*weight;shakeWeight+=envelope;
      }
      const divisor=Math.max(1,shakeWeight);
      return {scale:pose.zoom,x:shakeX/divisor,y:shakeY/divisor,cursor:{x:pose.x,y:pose.y}};
    }
    updateDynamicCamera(t){
      const active=this.cameraMode==='points'||this.cameraMode==='dynamic';
      const pulse=this.cameraMode==='points'?this.cameraPointAt(t):this.cameraMode==='dynamic'?this.cameraPulseAt(t):{scale:1,x:0,y:0};
      const cursor=pulse.cursor||ScoreFollower.cameraCursorAt(t,this.positions)||{x:this.container.offsetLeft||0,y:this.container.offsetTop||0};
      const scale=pulse.scale;this.cameraScale=scale;this.cameraPivotX=cursor.x;this.cameraPivotY=cursor.y;
      if(this.container){
        const ox=this.container.offsetLeft||0,oy=this.container.offsetTop||0;
        this.container.style.transformOrigin=`${(cursor.x-ox).toFixed(2)}px ${(cursor.y-oy).toFixed(2)}px`;
        this.container.style.transform=active&& (scale!==1||pulse.x||pulse.y)
          ?`translate(${pulse.x.toFixed(2)}px,${pulse.y.toFixed(2)}px) scale(${scale.toFixed(4)})`:'';
      }
      if(this.cameraSpacer&&this.cameraBaseWidth&&this.cameraBaseHeight){
        const padX=active&&(scale>1.001||Math.abs(pulse.x)>.1)?28:0;
        const padY=active&&(scale>1.001||Math.abs(pulse.y)>.1)?20:0;
        this.cameraSpacer.style.width=Math.ceil(this.cameraBaseWidth*scale+padX)+'px';
        this.cameraSpacer.style.height=Math.ceil(this.cameraBaseHeight*scale+padY)+'px';
      }
      return {pulse,cursor,scale};
    }
    // Music score stays one vertically scrollable document. Scroll movement is
    // interpolated around system transitions (not page flips).
    scrollAt(t){
      // SCOREMOTION_CAMERA_CONTINUITY_V2051 — preserve moving base; zoom around screen anchor.
      if(this.cameraMode==='continuous-points'&&this.scrollMode==='horizontal'&&window.ScoreCameraContinuityV2051){
        const w=this.viewport.clientWidth,content=Math.max(this.cameraBaseWidth||0,w),anchor=clamp(Number(this.effects.scorePositionX??38)/100,.05,.95);
        const p=window.ScoreCameraContinuityV2051.pose(this,t,w,content,anchor);
        if(p){
          const ox=this.container.offsetLeft||0,oy=this.container.offsetTop||0;
          this.cameraScale=p.scale;this.cameraPivotX=p.pivotX;this.cameraPivotY=this.viewport.clientHeight*.5;
          this.container.style.transformOrigin=`${(p.pivotX-ox).toFixed(4)}px ${(this.cameraPivotY-oy).toFixed(4)}px`;
          const melodyY=window.ScoreMelodyTrackingV2054?.shift(this,t,p.scale,this.cameraPivotY)??0;
          this.container.style.transform=p.scale!==1||p.x||p.y||melodyY?`translate(${p.x.toFixed(4)}px,${(p.y+melodyY).toFixed(4)}px) scale(${p.scale.toFixed(6)})`:'';
          if(this.cameraSpacer&&this.cameraBaseWidth&&this.cameraBaseHeight){
            this.cameraSpacer.style.width=Math.ceil(this.cameraBaseWidth*p.scale)+'px';
            this.cameraSpacer.style.height=Math.ceil(this.cameraBaseHeight*p.scale)+'px';
          }
          this.viewport.scrollLeft=p.scroll;this.viewport.scrollTop=0;return;
        }
      }
      const {pulse,cursor,scale}=this.updateDynamicCamera(t);
      if(this.cameraMode==='fixed')return;
      const dynamic=this.cameraMode==='points'||this.cameraMode==='dynamic';
      const maxX=Math.max(0,(this.cameraBaseWidth||this.viewport.scrollWidth)*scale-this.viewport.clientWidth+(dynamic&&(scale>1.001||Math.abs(pulse.x)>.1)?28:0));
      const maxY=Math.max(0,(this.cameraBaseHeight||this.viewport.scrollHeight)*scale-this.viewport.clientHeight+(dynamic&&(scale>1.001||Math.abs(pulse.y)>.1)?20:0));
      const pivotX=this.cameraPivotX??(this.container.offsetLeft||0),pivotY=this.cameraPivotY??(this.container.offsetTop||0);
      const screenX=x=>pivotX+(x-pivotX)*scale;
      const screenY=y=>pivotY+(y-pivotY)*scale;
      if(this.scrollMode==='horizontal'){
        if(!this._scoreContentWidth){
          const widths=this.container.querySelectorAll?Array.from(this.container.querySelectorAll('svg')).map(el=>el.getBoundingClientRect().width):[];
          this._scoreContentWidth=Math.max(this.container.scrollWidth,...widths);
        }
        const contentWidth=Math.max(this._scoreContentWidth,this.cameraBaseWidth||0)*scale;
        const anchorBase=clamp(Number(this.effects.scorePositionX??38)/100,.05,.95);
        const anchor=this.cameraMode==='cinematic'?clamp(anchorBase+.016*Math.sin(t*.13),.05,.95):anchorBase;
        const smoothX=this.cameraMode==='smooth-flow'?window.ScoreSmoothCameraV202?.scroll(this,t,this.viewport.clientWidth,contentWidth,anchor,ScoreFollower.cursorAt(t,this.positions,this.effects.cursorMotion)?.x):null;
        this.viewport.scrollLeft=dynamic&&cursor
          ?clamp(screenX(cursor.x)-this.viewport.clientWidth*clamp(anchorBase,.32,.48),0,Math.max(maxX,contentWidth-this.viewport.clientWidth))
          :(smoothX ?? ScoreFollower.cameraX(t,this.positions,this.viewport.clientWidth,contentWidth,anchor));
        this.viewport.scrollTop=0;
        if(this.cameraMode==='smooth-flow'&&Number.isFinite(smoothX)){const y=window.ScoreMelodyTrackingV2054?.shift(this,t)??0;if(y)this.container.style.transform=`translateY(${y.toFixed(4)}px)`;}
        return;
      }
      if(!this.lines.length)return;
      if(this.scrollMode==='page'&&!dynamic){
        const c=this.osmd.cursor.cursorElement,pos=c?.getBoundingClientRect();
        if(pos){const vr=this.viewport.getBoundingClientRect();
          this.viewport.scrollTop=Math.max(0,this.viewport.scrollTop+pos.top-vr.top-this.viewport.clientHeight*.38);}
        return;
      }
      const maxScroll=dynamic?maxY:Math.max(0,this.container.scrollHeight-this.viewport.clientHeight);
      const scorePosY=clamp((Number(this.effects.scorePositionY)||0)/100,0,1);
      const focusY=dynamic?.48:(.16+scorePosY*.54);
      const target=l=>clamp((dynamic?screenY(l.y):l.y)-this.viewport.clientHeight*focusY,0,maxScroll);
      if(dynamic&&cursor){
        this.viewport.scrollLeft=clamp(screenX(cursor.x)-this.viewport.clientWidth*clamp(Number(this.effects.scorePositionX??38)/100,.32,.48),0,maxX);
      }else this.viewport.scrollLeft=0;
      let scroll=target(this.lines[0]);
      for(let i=1;i<this.lines.length;i++){
        const boundary=this.lines[i].audio,start=boundary-1.25,end=boundary+.2;
        if(t<start)break;
        if(t<end){scroll=lerp(target(this.lines[i-1]),target(this.lines[i]),smooth((t-start)/(end-start)));break;}
        scroll=target(this.lines[i]);
      }
      this.viewport.scrollTop=scroll;
    }
    clearActiveNodes(){
      for(const {el,motionEl=el} of this.activeNodes){
        el.classList.remove('score-glowing');
        el.classList.remove('score-minimal-active');
        el.style.removeProperty('--score-note-active');
        el.style.removeProperty('--score-minimal-color');
        el.style.removeProperty('opacity');
        el.style.removeProperty('--score-glow-blur');
        motionEl.classList.remove('score-note-moving');
        motionEl.style.removeProperty('translate');
        motionEl.style.removeProperty('scale');
        motionEl.style.removeProperty('opacity');
      }
      this.activeNodes=[];
    }
    eventLightColor(velocity,entry=null){
      const palette=this.effects.staffColors;
      const chosen=palette?.enabled&&entry?.groupKey?palette.colors?.[entry.groupKey]:null;
      if(/^#[0-9a-f]{6}$/i.test(chosen||'')){
        // Strong notes brighten within the same staff hue, weak notes stay subdued.
        const k=Math.max(0,Math.min(1,(Number(velocity)||64)/127));
        const towardWhite=.05+.34*k;
        const rgb=[1,3,5].map(i=>parseInt(chosen.slice(i,i+2),16));
        return '#'+rgb.map(v=>Math.round(v+(255-v)*towardWhite).toString(16).padStart(2,'0')).join('');
      }
      if(window.ScoreStudio?.noteLightColor)
        return window.ScoreStudio.noteLightColor(this.effects,velocity,this.colors().accent,this.velocityRange,entry);
      return this.colors().accent;
    }
    activeTies(t){
      // Binary-search the note time window rather than walking all earlier
      // tie continuations on every 30fps export frame.
      const events=this.tieContinuations||[];
      const bound=t-(this.longestTie||0)-.001;
      let lo=0,hi=events.length;
      while(lo<hi){const m=(lo+hi)>>>1;if(events[m].audio<bound)lo=m+1;else hi=m;}
      const active=[];
      for(let i=lo;i<events.length&&events[i].audio<=t;i++)
        if(events[i].endAudio>=t)active.push(events[i]);
      return active;
    }
    colorActiveNodes(){
      this.activeNodes.forEach(item=>{
        const {el,velocity,entry}=item;
        if(this.effects.minimalMode){
          const color=this.minimalColor(velocity,entry);
          item.minimalColor=color;
          el.style.setProperty('--score-minimal-color',color);
        }else{
          const color=this.eventLightColor(velocity,entry);
          item.color=color;
          el.style.setProperty('--score-note-active',color);
        }
      });
    }
    minimalColor(velocity,entry=null){
      const colors=this.colors();
      const palette=this.effects.minimalPalette;
      const accent=this.effects.lightColorPreset==='random'&&entry
        ?window.ScoreStudio.randomNoteColor(entry)
        :(window.ScoreStudio.minimalNoteAccent(palette,velocity,
          this.effects.velocityScale,this.velocityRange,this.effects.auroraLow,this.effects.auroraHigh)||colors.accent);
      return window.ScoreStudio.minimalActiveColor(accent,colors.ink,colors.paper,velocity,
        this.effects.velocityScale,this.velocityRange);
    }
    updateNoteEffects(t,changed){
      const effect=this.effects;
      // The active events live on the AUDIO axis, one event per physical key
      // attack. Therefore rolled chords twinkle in played order, not all at once.
      this.clearActiveNodes();
      if(this.overlay?.childElementCount)this.overlay.replaceChildren();
      if(effect.minimalMode){
        const events=this.scoreLightEvents||this.noteTriggers,earliest=t-(this.longestLightTrigger||this.longestTrigger||.12)-.001;
        let lo=0,hi=events.length;
        while(lo<hi){const m=(lo+hi)>>>1;if(events[m].audio<earliest)lo=m+1;else hi=m;}
        const activate=entry=>{
          const el=entry.headEl||entry.el;if(!el)return;
          if((window.ScoreMelodyHighlight?.gain?.(entry,effect.melodyHighlight)??1)<=0)return;
          const minColor=this.minimalColor(entry.velocity,entry);
          el.classList.add('score-minimal-active');
          el.style.setProperty('--score-minimal-color',minColor);
          this.activeNodes.push({el,motionEl:entry.el,velocity:entry.velocity,entry,minimalColor:minColor});
        };
        for(let i=lo;i<events.length&&events[i].audio<=t;i++){
          const entry=events[i];
          if((entry.nextTrillAudio==null||t<entry.nextTrillAudio)&&t<Math.max(entry.audio+.08,entry.endAudio))activate(entry);
        }
        for(const hold of this.activeTies(t))activate(hold);
        return;
      }
      if(!effect.sparkle&&!effect.noteMotion)return;
      const events=this.scoreLightEvents||this.noteTriggers;
      let lo=0,hi=events.length;
      while(lo<hi){const m=(lo+hi)>>>1;if(events[m].audio<t-1.05)lo=m+1;else hi=m;}
      // Ties continue across a bar without another MIDI attack: illuminate
      // the continuation head with the ORIGINAL velocity/color, not a burst.
      if(effect.sparkle){
        for(const hold of this.activeTies(t)){
          const motionEl=hold.el,el=hold.headEl||motionEl;
          const remaining=clamp((hold.endAudio-t)/.28,0,1);
          const melodyGain=window.ScoreMelodyHighlight?.gain?.(hold,effect.melodyHighlight)??1;
          if(melodyGain<=0)continue;
          const tieColor=window.ScoreMelodyHighlight?.lightColor?.(this.eventLightColor(hold.velocity,hold),melodyGain,this.colors().ink)||this.eventLightColor(hold.velocity,hold);
          const spread=window.ScoreStudio?.pitchLightProfile(hold.pitch)?.spread||1;
          const tieBlur=Number(((1.8+1.4*remaining)*spread*Math.sqrt(melodyGain)).toFixed(2));
          el.classList.add('score-glowing');
          el.style.setProperty('--score-note-active',tieColor);
          el.style.setProperty('--score-glow-blur',`${tieBlur.toFixed(2)}px`);
          this.activeNodes.push({el,motionEl,velocity:hold.velocity,entry:hold,age:1,seed:hold.pitch+hold.audio,melodyGain,color:tieColor,blurPx:tieBlur});
        }
      }
      let box=null;
      for(let i=lo;i<events.length&&events[i].audio<=t+.03;i++){
        const entry=events[i],elapsed=t-entry.audio;
        if(entry.nextTrillAudio!=null&&t>=entry.nextTrillAudio)continue;
        const dyn=ScoreFollower.dynamics(entry.velocity,elapsed,effect);
        if(!dyn.alive)continue;
        const motionEl=entry.el,el=entry.headEl||motionEl;
        const melodyGain=window.ScoreMelodyHighlight?.gain?.(entry,effect.melodyHighlight)??1;
        if(melodyGain<=0)continue;
        const noteLightColor=window.ScoreMelodyHighlight?.lightColor?.(this.eventLightColor(entry.velocity,entry),melodyGain,this.colors().ink)||this.eventLightColor(entry.velocity,entry);
        const spread=window.ScoreStudio?.pitchLightProfile(entry.pitch)?.spread||1;
        const blurPx=Number(((2+dyn.intensity*2.2)*spread*Math.sqrt(melodyGain)).toFixed(2));
        this.activeNodes.push({el,motionEl,velocity:entry.velocity,entry,age:elapsed,seed:entry.pitch+entry.audio,melodyGain,color:noteLightColor,blurPx});
        el.classList.toggle('score-glowing',Boolean(effect.sparkle));
        motionEl.classList.toggle('score-note-moving',Boolean(effect.noteMotion));
        if(effect.noteMotion){
          motionEl.style.setProperty('translate',`${dyn.dx.toFixed(3)}px ${dyn.dy.toFixed(3)}px`);
          motionEl.style.setProperty('scale',dyn.scale.toFixed(4));
        }
        el.style.setProperty('--score-note-active',noteLightColor);
        el.style.setProperty('--score-glow-blur',`${blurPx.toFixed(2)}px`);
        for(const extra of entry.fallbackHeads||[]){
          extra.el.classList.toggle('score-glowing',Boolean(effect.sparkle));
          extra.el.style.setProperty('--score-note-active',noteLightColor);
          extra.el.style.setProperty('--score-glow-blur',`${blurPx.toFixed(2)}px`);
          this.activeNodes.push({el:extra.el,velocity:entry.velocity,age:elapsed,seed:entry.pitch+entry.audio,color:noteLightColor,blurPx});
        }
        if(!effect.sparkle||!this.overlay)continue;
        if(this.gpuParticles)continue;
        // Recompute only when a note was not available at layout prepass.
        let cx=entry.noteX,cy=entry.noteY;
        if(!Number.isFinite(cx)||!Number.isFinite(cy)){
          if(!box)box=this.container.getBoundingClientRect();
          const r=el.getBoundingClientRect();
          if(!r.width||!r.height)continue;
          const scale=this.viewport.getBoundingClientRect().width/this.viewport.clientWidth||1;
          cx=(r.left+r.width*.5-box.left)/scale;
          cy=(r.top+r.height*.5-box.top)/scale;
        }
        // Keep note light attached to the engraved notehead. A short streak
        // and a few restrained particles carry motion without large orbs.
        const trails=Math.round(1+Math.min(2,dyn.intensity));
        for(let j=0;j<trails;j++){
          const trail=document.createElement('i');trail.className='note-trail';
          const phase=elapsed*13+j*2.4+entry.pitch*.15;
          trail.style.left=`${cx+Math.sin(phase)*13*dyn.progress}px`;
          trail.style.top=`${cy-7-22*dyn.progress-j*6}px`;
          trail.style.width=`${12+dyn.intensity*17}px`;
          trail.style.opacity=String(clamp(dyn.opacity*(.34-j*.075)*melodyGain,0,1));
          trail.style.setProperty('--score-glow',noteLightColor);
          trail.style.transform=`translate(-50%,-50%) rotate(${-52+j*31}deg)`;
          this.overlay.appendChild(trail);
        }
        const count=Math.min(9,Math.max(1,Math.round(1+dyn.intensity*4)));
        for(let j=0;j<count;j++){
          const theta=j*2.399+entry.pitch*.37+elapsed*1.5;
          const radius=6+j*2.5+elapsed*20*dyn.intensity;
          const star=document.createElement('i');star.className='note-star';
          star.style.left=`${cx+Math.cos(theta)*radius}px`;
          star.style.top=`${cy+Math.sin(theta)*radius*.75-7*dyn.progress}px`;
          star.style.opacity=String(clamp(dyn.opacity*(.35+.65*Math.sin(elapsed*17+j*2)**2)*melodyGain,0,1));
          star.style.setProperty('--score-accent',noteLightColor);
          star.style.transform=`translate(-50%,-50%) rotate(45deg) scale(${(.25+dyn.intensity*.58).toFixed(3)})`;
          this.overlay.appendChild(star);
        }
      }
    }
    updateAmbient(t){ return; }
  }
  ScoreFollower.pickNoteheadForChord=pickNoteheadForChord;
  window.ScoreFollower=ScoreFollower;
})();
