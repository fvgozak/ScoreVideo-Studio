"""Optional real-browser test. pip install playwright; use CHROMIUM or playwright install chromium."""
import argparse, json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]

def fixture():
    measures=[]
    for i in range(1,9):
        attr='<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>' if i==1 else ''
        notes=''.join(f'<note><pitch><step>{p}</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>' for p in 'CDEFGFED')
        bass=''.join(f'<note><pitch><step>{p}</step><octave>3</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>2</staff></note>' for p in 'CG')
        measures.append(f'<measure number="{i}">{attr}{notes}<backup><duration>16</duration></backup>{bass}</measure>')
    return '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'+''.join(measures)+'</part></score-partwise>'

def main():
    p=argparse.ArgumentParser();p.add_argument('--osmd',type=Path,default=ROOT/'static/vendor/opensheetmusicdisplay.min.js');a=p.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=['--no-sandbox']);pg=b.new_page();pg.set_content('<div id="score" style="width:1000px"></div>');pg.add_script_tag(path=str(a.osmd.resolve()));pg.add_script_tag(path=str(ROOT/'static/layout-director-v14.js'))
        results=pg.evaluate('''async xml=>{
          const out={};for(const mode of ['singleline','page']){
            out[mode]={};for(const preset of ['baseline','original','compact','spacious','originalAgain']){
              const host=document.querySelector('#score');host.replaceChildren();host.style.width='1000px';
              const osmd=new opensheetmusicdisplay.OpenSheetMusicDisplay(host,{backend:'svg',autoResize:false,drawTitle:false,drawComposer:false,renderSingleHorizontalStaffline:mode==='singleline',newSystemFromXML:false,newPageFromXML:false,newSystemFromNewPageInXML:false});
              await osmd.load(xml);let r=osmd.EngravingRules;if(mode==='singleline'){r.SheetMaximumWidth=1000000;r.RenderSingleHorizontalStaffline=true;}
              r.SVGMergeSingleChildGroups=false;
              const report=preset==='baseline'?null:ScoreLayoutDirectorV14.configure(osmd,preset==='originalAgain'?'original':preset);
              osmd.render();let systems=osmd.GraphicSheet.MusicPages.flatMap(p=>p.MusicSystems);let m=osmd.GraphicSheet.MeasureList;
              const heads=[...host.querySelectorAll('.vf-notehead')].map(n=>{const x=n.getBoundingClientRect();return [x.x,x.y]});
              const staff=systems[0].StaffLines;const g=staff[1].PositionAndShape.AbsolutePosition.y-staff[0].PositionAndShape.AbsolutePosition.y;
              out[mode][preset]={systems:systems.length,measures:m.length,heads:heads.length,staffGap:g,width:Number.parseFloat(host.querySelector('svg').getAttribute('width')),span:Math.max(...heads.map(h=>h[0]))-Math.min(...heads.map(h=>h[0])),report};
              if(!heads.length||!heads.flat().every(Number.isFinite))throw Error('No valid noteheads');
              osmd.clear();
            }
          }return out;
        }''',fixture());b.close()
    for mode,v in results.items():
        base=v['baseline'];
        for key in ['original','originalAgain']:
            for field in ['systems','measures','heads','staffGap','width','span']:assert abs(v[key][field]-base[field])<0.1,(mode,key,field,v)
        for key in ['compact','spacious']:
            assert v[key]['heads']==base['heads']==80 and v[key]['measures']==8,(mode,key,v)
            assert not v[key]['report']['unsupported'],(mode,key,v[key])
        if mode=='singleline':
            assert all(x['systems']==1 for x in v.values()),v
            assert v['compact']['span']<base['span']<v['spacious']['span'],v
        assert v['spacious']['staffGap']>base['staffGap'],v
        print(mode,json.dumps({k:{f:round(x[f],2) for f in ['systems','heads','staffGap','span','width']} for k,x in v.items()}))
    print('PASS: actual OSMD layout spacing, notehead counts and default geometry')
if __name__=='__main__':main()
