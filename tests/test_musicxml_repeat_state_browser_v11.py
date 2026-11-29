#!/usr/bin/env python3
"""Actual browser XML/OSMD repeat direction regression."""
from pathlib import Path
import argparse,json,os,shutil
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1];S=ROOT/'static'
p=argparse.ArgumentParser();p.add_argument('musicxml',nargs='?');args=p.parse_args()
JS=r'''async real=>{
 const C=ScoreLocalCodec,u=C._unfoldForTest,ok=(b,m)=>{if(!b)throw Error(m)},parse=x=>new DOMParser().parseFromString(x,'application/xml'),ms=x=>[...parse(x).querySelectorAll('part > measure')];
 const a='<attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>',n='<note><pitch><step>C</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type></note>',L='<barline location="left"><repeat direction="forward"/></barline>',R='<barline location="right"><repeat direction="backward"/></barline>';
 const tempo=(b,s='')=>`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${b}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${b}"${s}/></direction>`;
 const oct=(t,staff=1,size=8)=>`<direction placement="above"><direction-type><octave-shift type="${t}" size="${size}" number="1"/></direction-type><staff>${staff}</staff></direction>`;
 const wrap=rows=>`<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${rows.map((r,i)=>`<measure number="${i+1}">${r}</measure>`).join('')}</part></score-partwise>`;
 const bpm=m=>[...m.querySelectorAll('sound[tempo]')].map(s=>s.getAttribute('tempo')).join(','),octs=m=>[...m.querySelectorAll('octave-shift')].map(s=>s.getAttribute('type')).join(',');
 const xml=wrap([a+tempo(83,' dynamics="55"')+n,L+n,tempo(115)+n+R,n]);const v1=u(xml,'state1').xml,v11=u(xml).xml,m=ms(v11);
 ok(m.length===6&&bpm(m[3])==='83','restore tempo at repeat');ok(!m[3].querySelector('sound[dynamics]'),'no unrelated sound state');ok(m[3].querySelector('metronome per-minute').textContent==='83','visible metronome');ok(C.repairRepeatClefs(xml,v1)===v11,'migrate V1');ok(C.repairRepeatClefs(xml,v1,false)===null,'protect edited project');ok(C.repairRepeatClefs(xml,v11)===null,'idempotent');ok(JSON.stringify(C.decodeScore(v1))===JSON.stringify(C.decodeScore(v11)),'MIDI analysis unchanged');
 const explicit=ms(u(wrap([a+tempo(83)+n,L+tempo(90)+n,tempo(115)+n+R,n])).xml);ok(bpm(explicit[3])==='90','explicit tempo wins');
 const sound=ms(u(wrap([a+'<sound tempo="83" dynamics="55"/>'+n,L+n,tempo(115)+n+R,n])).xml);ok(bpm(sound[3])==='83'&&!sound[3].querySelector('metronome,sound[dynamics]'),'sound-only restore');
 const unknown=ms(u(wrap([a+n,L+n,tempo(115)+n+R,n])).xml);ok(!unknown[3].querySelector('sound[tempo]'),'no invented unknown tempo');
 const reopen=wrap([a+oct('down')+n,L+n,n+oct('stop')+R,n]);const reopened=u(reopen).xml,rm=ms(reopened);ok(octs(rm[3])==='down'&&octs(rm[4])==='stop','reopen octave at jump');
 const close=wrap([a+n,L+n,oct('down')+n+R,n+oct('stop')]);const closed=u(close).xml,cm=ms(closed);ok(octs(cm[2])==='down,stop'&&octs(cm[3])===''&&octs(cm[4])==='down','close octave at jump');
 const unsafe=wrap([a+n,L+n,oct('down')+oct('up')+n+R,n+oct('stop')]);ok(u(unsafe).xml===u(unsafe,'state1').xml,'overlap protected');
 const verify=async x=>{const osmd=new opensheetmusicdisplay.OpenSheetMusicDisplay(document.getElementById('score'),{backend:'svg',drawTitle:false,drawComposer:false,renderSingleHorizontalStaffline:true});await osmd.load(x);osmd.render();const out=osmd.GraphicSheet.MeasureList.map(row=>row[0].staffEntries.flatMap(e=>e.graphicalVoiceEntries.flatMap(v=>v.notes)).filter(n=>!n.sourceNote.isRest()).map(n=>({y:n.PositionAndShape.AbsolutePosition.y,keys:n.vfnote?.[0]?.keys,halfTone:n.sourceNote.halfTone})));osmd.clear();return out;};
 const lower=wrap([a+oct('up')+n,L+n,n+oct('stop')+R,n]).replaceAll('<octave>6</octave>','<octave>3</octave>');const lowerRender=await verify(u(lower).xml);ok(lowerRender[1][0].keys[0]===lowerRender[3][0].keys[0]&&lowerRender[1][0].keys[0]!==lowerRender[5][0].keys[0],'OSMD 8vb restoration');const tempoRender=await verify(v11),reopenRender=await verify(reopened),closeRender=await verify(closed);ok(tempoRender.length===6&&reopenRender.length===6&&closeRender.length===6,'OSMD accepts fixtures');
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);ok(equal(reopenRender[1].map(n=>n.keys),reopenRender[3].map(n=>n.keys))&& !equal(reopenRender[3].map(n=>n.keys),reopenRender[5].map(n=>n.keys)),'OSMD reopened octave pitch placement');ok(equal(closeRender[1].map(n=>n.keys),closeRender[3].map(n=>n.keys))&&!equal(closeRender[2].map(n=>n.keys),closeRender[3].map(n=>n.keys)),'OSMD closed octave pitch placement');
 let actual=null;if(real){const a=u(real,'state1').xml,b=u(real).xml;ok(ms(b).length===162,'actual measure count');ok(equal(C.decodeScore(a),C.decodeScore(b)),'actual analysis unchanged');ok(C.repairRepeatClefs(real,a)===b||a===b,'actual migration');await verify(b);actual={measures:162,tempoRestorations:ms(b).reduce((s,m,i)=>s+(bpm(m)!==bpm(ms(a)[i])?1:0),0)};}
 return {tempoRender,reopenRender,closeRender,lowerRender,actual};
}'''
with sync_playwright() as p:
    exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium');b=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],**({'executable_path':exe} if exe else {}))
    try:
        page=b.new_page(viewport={'width':1800,'height':900});page.set_content('<div id="score" style="width:1700px"></div>');page.add_script_tag(content=(S/'local-project-codec.js').read_text().replace('root.ScoreLocalCodec={','root.ScoreLocalCodec={_unfoldForTest:unfoldScore,'));page.add_script_tag(path=S/'vendor/opensheetmusicdisplay.min.js');print('PASS:',json.dumps(page.evaluate(JS,Path(args.musicxml).read_text() if args.musicxml else None)))
    finally:b.close()
