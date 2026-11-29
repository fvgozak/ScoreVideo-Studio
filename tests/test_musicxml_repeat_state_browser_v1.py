#!/usr/bin/env python3
"""Chromium XML and actual OSMD regression. Optional original score path."""
from pathlib import Path
import argparse,os,shutil,json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]; S=ROOT/'static'
p=argparse.ArgumentParser();p.add_argument('musicxml',nargs='?');args=p.parse_args()
JS=r'''async real=>{
 const C=ScoreLocalCodec,unfold=C._unfoldForTest,check=(ok,msg)=>{if(!ok)throw Error(msg);};
 const parse=x=>new DOMParser().parseFromString(x,'application/xml'),measures=x=>[...parse(x).querySelectorAll('part > measure')];
 const key=(f,n='')=>`<key${n?` number="${n}"`:''}><fifths>${f}</fifths><mode>major</mode></key>`;
 const time=(b,t)=>`<time><beats>${b}</beats><beat-type>${t}</beat-type></time>`;
 const tr=n=>`<transpose><chromatic>${n}</chromatic></transpose>`;
 const div=n=>`<divisions>${n}</divisions>`;
 const clef=(s='G',l=2)=>`<clef><sign>${s}</sign><line>${l}</line></clef>`;
 const note=(d,s='C')=>`<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>${d}</duration><type>quarter</type></note>`;
 const attr=x=>x?`<attributes>${x}</attributes>`:'';
 const left='<barline location="left"><repeat direction="forward"/></barline>',right='<barline location="right"><repeat direction="backward"/></barline>';
 const wrap=(ms,second=null)=>`<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part>${second?'<score-part id="P2"><part-name>Clarinet</part-name></score-part>':''}</part-list>${[ms,...(second?[second]:[])].map((rows,p)=>`<part id="P${p+1}">${rows.map((r,i)=>`<measure number="${i+1}">${r}</measure>`).join('')}</part>`).join('')}</score-partwise>`;
 const base=(timing=false,explicit=false)=>wrap([
   attr(div(2)+key(2)+time(3,4)+clef())+note(2,'C'),
   left+(explicit?attr(key(1)+time(2,4)): '')+note(2,'D'),
   attr((timing?div(4):'')+key(-3)+time(4,4)+clef('F',4)+(timing?tr(-2):''))+note(timing?4:2,'E'),
   note(timing?4:2,'F')+right,
   note(timing?4:2,'G')]);
 const safe=base(),old=unfold(safe,false).xml,clefs=unfold(safe,'clef').xml,fixed=unfold(safe).xml;
 const m=measures(fixed),jump=m[4],get=(el,q)=>el.querySelector(q)?.textContent.trim();
 check(m.length===8,'measure order');check(get(jump,'key fifths')==='2','key restore');check(get(jump,'time beats')==='3','meter restore');check(get(jump,'clef sign')==='G','clef restore');check(!jump.querySelector('divisions,transpose'),'redundant state');
 check([...jump.querySelector('attributes').children].map(n=>n.localName).join(',')==='key,time,clef','schema order');
 check(C.repairRepeatClefs(safe,old)===fixed,'pre-clef migration');check(C.repairRepeatClefs(safe,clefs)===fixed,'clef-only migration');check(C.repairRepeatClefs(safe,fixed)===null,'idempotent migration');
 const changed=parse(clefs);changed.querySelector('note pitch step').textContent='B';check(!C.repairRepeatClefs(safe,new XMLSerializer().serializeToString(changed)),'modified playback protection');
 const exact=base(true),f2=unfold(exact).xml,c2=unfold(exact,'clef').xml,o2=unfold(exact,false).xml,j2=measures(f2)[4];
 check(get(j2,'divisions')==='2'&&get(j2,'transpose chromatic')==='0','restore divisions/implicit concert transpose');
 const written=C.decodeScore(exact),expanded=C.decodeScore(f2);const order=[0,1,2,3,1,2,3,4];
 check(JSON.stringify(expanded.groups.map(g=>g.pitches))===JSON.stringify(order.map(i=>written.groups[i].pitches)),'written pitch inheritance');check(expanded.measureStarts.every((x,i)=>x===i),'written beat inheritance');
 check(C.repairRepeatClefs(exact,c2)===null,'unsafe migration declined');check(C.repairRepeatClefs(exact,o2)===c2,'safe clef-only fallback');
 const timing={note_events:expanded.groups.flatMap(g=>g.pitches.map(pitch=>({beat:g.beat,pitch,second:g.beat*.5,end_second:g.beat*.5+.4,velocity:90,channel:0}))),tempo_map:[{beat:0,second:0,tempo_us:500000}]};timing.note_count=timing.note_events.length;
 const result=C.selectPerformance(exact,timing,'v1');check(result.repeat_info.mode==='unfolded'&&result.alignment.matched_notes===8,'new project actual MIDI matching');
 const ex=measures(unfold(base(false,true)).xml)[4];check(ex.querySelectorAll('key').length===1&&get(ex,'key fifths')==='1'&&get(ex,'time beats')==='2','explicit values win');
 // Changes after the first note must not suppress the entry restoration.
 const late=wrap([attr(div(1)+key(2)+time(1,4)+clef())+note(1),left+note(1)+attr(key(1)),attr(key(-2))+note(1)+right,note(1)]);
 const lm=measures(unfold(late).xml)[3];check(get(lm,'attributes key fifths')==='2'&&[...lm.querySelectorAll('key fifths')].at(-1).textContent==='1','mid-measure state retained');
 // A skipped first ending carries a written state which must be restored at
 // the second ending even when the playback never visited that change.
 const ending=wrap([attr(div(1)+key(0)+time(1,4)+clef())+note(1),left+note(1),'<barline location="left"><ending number="1" type="start"/></barline>'+attr(key(4))+note(1)+'<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>','<barline location="left"><ending number="2" type="start"/></barline>'+note(1)+'<barline location="right"><ending number="2" type="discontinue"/></barline>']);
 const em=measures(unfold(ending).xml);check(em.length===5&&get(em[3],'key fifths')==='0'&&get(em[4],'key fifths')==='4','first/second ending states');
 // Staff-specific keys retain independent state; global reset applies to all.
 const mk=wrap([attr(div(1)+key(2)+key(-1,'2')+time(1,4)+'<staves>2</staves>'+clef())+note(1),left+note(1),attr(key(4))+note(1)+right,note(1)]);
 const mm=measures(unfold(mk).xml)[3];check(get(mm,'key[number="1"] fifths')==='2'&&get(mm,'key[number="2"] fifths')==='-1','staff key restore');
 const parts=wrap([attr(div(1)+key(2)+time(1,4))+note(1),left+note(1),attr(key(4))+note(1)+right,note(1)],[attr(div(1)+key(-2)+time(1,4))+note(1),note(1),attr(key(-4))+note(1),note(1)]);
 const pp=parse(unfold(parts).xml);check(get(pp,'part[id="P1"] measure[number="4"] key fifths')==='2'&&get(pp,'part[id="P2"] measure[number="4"] key fifths')==='-2','independent part state');
 // Actual OSMD accepts the expanded document and renders restored attributes.
 const osmd=new opensheetmusicdisplay.OpenSheetMusicDisplay(document.getElementById('score'),{backend:'svg',drawTitle:false,drawComposer:false,renderSingleHorizontalStaffline:true});
 await osmd.load(fixed);osmd.render();check(osmd.GraphicSheet.MeasureList.length===8,'OSMD expanded measure count');check(document.querySelector('#score svg'),'OSMD SVG');const src=osmd.Sheet.SourceMeasures;const keyAt=i=>src[i].FirstInstructionsStaffEntries[0]?.Instructions.find(x=>'keyType' in x)?.keyType;check(keyAt(4)===2&&keyAt(2)===-3,'OSMD key restoration');check(src[4].ActiveTimeSignature.Numerator===3&&src[2].ActiveTimeSignature.Numerator===4,'OSMD meter restoration');osmd.clear();
 let report={syntheticFixtures:8,actualScore:null};
 if(real){const l=unfold(real,'clef').xml,f=unfold(real).xml;check(measures(f).length===162,'actual score 162 measures');check(C.decodeScore(f).groups.length===C.decodeScore(l).groups.length,'actual attack count');check(JSON.stringify(C.decodeScore(f).groups)===JSON.stringify(C.decodeScore(l).groups),'actual groups unchanged');await osmd.load(f);osmd.render();const notes=osmd.GraphicSheet.MeasureList[105][1].staffEntries.flatMap(e=>e.graphicalVoiceEntries.flatMap(v=>v.notes)).filter(n=>!n.sourceNote.isRest());check(notes.length&&notes.every(n=>n.vfnote?.[0]?.clef==='treble'),'actual repeat clef');report.actualScore={measures:162,clef:notes[0].vfnote[0].clef};}
 return report;
}'''
with sync_playwright() as p:
    exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium');b=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],**({'executable_path':exe} if exe else {}))
    try:
        page=b.new_page(viewport={'width':1800,'height':900});page.set_content('<div id="score" style="width:1700px"></div>')
        page.add_script_tag(content=(S/'local-project-codec.js').read_text().replace('root.ScoreLocalCodec={','root.ScoreLocalCodec={_unfoldForTest:unfoldScore,'));page.add_script_tag(path=S/'vendor/opensheetmusicdisplay.min.js')
        print('PASS: repeat attributes, safe migration, explicit/mid-measure changes, endings, staff keys, parts, alignment, actual OSMD',json.dumps(page.evaluate(JS,Path(args.musicxml).read_text() if args.musicxml else None)))
    finally:b.close()
