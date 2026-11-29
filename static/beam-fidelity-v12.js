/* ScoreMotion Beam & Stem Fidelity 1.2. No SVG geometry mutation. */
(function(root){
'use strict';
let current=null;
function configure(osmd){
  const rules=osmd?.EngravingRules;
  if(!rules)throw Error('OSMD engraving rules unavailable');
  const expected={AutoBeamNotes:false,SetWantedStemDirectionByXml:true,FlatBeams:false};
  const unsupported=[];
  for(const [key,value] of Object.entries(expected)){
    if(typeof rules[key]!=='boolean'){unsupported.push(key);continue;}
    rules[key]=value;
  }
  const result={version:'1.2',unsupported,expected};
  current=typeof WeakRef==='function'?new WeakRef(osmd):{deref:()=>osmd};
  if(unsupported.length)console.warn('ScoreMotion beam policy: unsupported rules',unsupported);
  return result;
}
function audit(osmd=current?.deref(),enumType=root.opensheetmusicdisplay?.StemDirectionType){
  const out={version:'1.2',status:'ok',scope:'OSMD parsed source vs graphical model; not raw XML or SVG visual proof',rules:{},counts:{entries:0,explicitStems:0,matchedStems:0,mismatchedStems:0,unverifiedStems:0,conflictingStems:0,sourceBeams:0,matchedBeams:0,unverifiedBeams:0,crossStaffBeams:0,renderedBeams:0,unexpectedMembers:0,slopesAvailable:0},issues:[],beams:[],truncated:false};
  if(!osmd){out.status='no-score';return out;}
  const r=osmd.EngravingRules||{};
  for(const k of ['AutoBeamNotes','SetWantedStemDirectionByXml','FlatBeams'])out.rules[k]=typeof r[k]==='boolean'?r[k]:null;
  const rows=osmd.GraphicSheet?.MeasureList??osmd.GraphicSheet?.measureList;
  const c=out.counts; const groups=new Map(),rendered=new Map(),seen=new Set(),noteMap=new Map();
  const issue=(x)=>{if(out.issues.length<300)out.issues.push(x);else out.truncated=true;};
  if(!Array.isArray(rows)||!rows.length){out.status='no-graphical-measures';return out;}
  const dir=x=>enumType&&x===enumType.Up&&enumType.Up!==undefined?'up':enumType&&x===enumType.Down&&enumType.Down!==undefined?'down':null;
  for(let mi=0;mi<rows.length;mi++)for(const [si,m] of (rows[mi]||[]).entries()){
    for(const entry of m?.staffEntries||[])for(const g of entry?.graphicalVoiceEntries||[]){
      if(!g||seen.has(g))continue;seen.add(g);
      const ve=g.parentVoiceEntry;const vf=g.vfStaveNote;
      const notes=(g.notes||[]).map(n=>n?.sourceNote).filter(n=>n&&!(typeof n.isRest==='function'?n.isRest():n.isRestFlag)&&n.PrintObject!==false);
      if(!notes.length)continue;c.entries++;
      const loc={measure:mi+1,measureLabel:String(m?.parentSourceMeasure?.MeasureNumberXML??m?.MeasureNumber??mi+1),staff:si+1,voice:ve?.ParentVoice?.VoiceId??null,quarter:Number.isFinite(ve?.Timestamp?.RealValue)?ve.Timestamp.RealValue*4:null};
      let actual=null,rb=null;
      try{const d=vf?.getStemDirection?.();actual=d===1?'up':d===-1?'down':null;if(vf?.hasStem?.()===false)actual=null;rb=vf?.getBeam?.()??vf?.beam??null;}catch(_){/* unsupported model */}
      const hints=new Set(notes.map(n=>dir(n.StemDirectionXml??n.stemDirectionXml)).filter(Boolean));
      if(!hints.size){const d=dir(ve?.StemDirectionXml);if(d)hints.add(d);}
      if(hints.size>1){c.conflictingStems++;issue({...loc,type:'conflicting-source-stems',expected:[...hints]});}
      else if(hints.size===1){c.explicitStems++;const expected=[...hints][0];if(!actual){c.unverifiedStems++;issue({...loc,type:'stem-unverified',expected});}else if(actual===expected)c.matchedStems++;else{c.mismatchedStems++;issue({...loc,type:'stem-mismatch',expected,actual});}}
      for(const n of notes){
        const sb=n.NoteBeam;
        noteMap.set(n,{vf,rb,staff:si+1,loc});
        if(!sb)continue;
        if(!groups.has(sb))groups.set(sb,{notes:new Set(),loc});groups.get(sb).notes.add(n);
      }
      if(rb){if(!rendered.has(rb))rendered.set(rb,new Set());for(const n of notes)rendered.get(rb).add(n);}
    }
  }
  c.renderedBeams=rendered.size;c.sourceBeams=groups.size;
  for(const [sb,group] of groups){
    const source=Array.isArray(sb.Notes)?sb.Notes:[];
    const pitched=source.filter(n=>n&&!(typeof n.isRest==='function'?n.isRest():n.isRestFlag)&&n.PrintObject!==false);
    const mapped=pitched.map(n=>noteMap.get(n));
    const staffs=new Set(mapped.filter(Boolean).map(n=>n.staff));
    const rbs=new Set(mapped.filter(Boolean).map(n=>n.rb).filter(Boolean));
    const expected=new Set(mapped.filter(Boolean).map(n=>n.vf).filter(Boolean));
    let status='unverified',extra=0,angle=null;
    if(staffs.size>1)c.crossStaffBeams++;
    // A source beam with one rendered chord, hidden notes, or split geometry is not a verified match.
    if(pitched.length&&mapped.every(n=>n?.vf&&n.rb)&&expected.size>=2&&rbs.size===1){
      const rb=[...rbs][0];const rn=rb.getNotes?.()??rb.notes;
      if(Array.isArray(rn)){
        const actual=new Set(rn);extra=[...actual].filter(n=>!expected.has(n)).length;
        // Rests can legitimately participate in a beam. Report extra tickables as unverified, not a defect.
        if([...expected].every(n=>actual.has(n))&&extra===0){status='matched';c.matchedBeams++;}
        if(extra)c.unexpectedMembers+=extra;
      }
      if(typeof rb.slope==='number'&&Number.isFinite(rb.slope)&&rb.postFormatted===true){angle=Math.atan(rb.slope)*180/Math.PI;c.slopesAvailable++;}
    }
    if(status!=='matched'){c.unverifiedBeams++;issue({...group.loc,type:'beam-unverified',crossStaff:staffs.size>1,sourceNotes:pitched.length,mappedNotes:mapped.filter(Boolean).length,renderedGroups:rbs.size,extra});}
    if(out.beams.length<500)out.beams.push({...group.loc,status,staffs:[...staffs],sourceNotes:pitched.length,renderedGroups:rbs.size,angleDegrees:angle});else out.truncated=true;
  }
  if(!c.entries)out.status='no-graphical-entries';else if(!enumType)out.status='partial-stem-enum-unavailable';
  return out;
}
const api={configure,audit};root.ScoreBeamFidelityV12=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
