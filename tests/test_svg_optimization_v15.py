#!/usr/bin/env python3
"""Browser verification using project's real local OSMD; optionally demand native compact rule."""
import argparse, json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--require-native',action='store_true');a=p.parse_args()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1600,'height':900});page.set_content('<div id="a" style="width:1000px"></div><div id="b" style="width:1000px"></div>')
    page.add_script_tag(path=str((a.root/'static/vendor/opensheetmusicdisplay.min.js').resolve()));page.add_script_tag(path=str((a.root/'static/score-core.js').resolve()));page.add_script_tag(path=str(ROOT/'tools/osmd-svg-v15/lab.js'))
    result=page.evaluate('''async()=>{const api=ScoreSvgOptimizationV15,a=document.querySelector('#a'),b=document.querySelector('#b');let r=await api.compareMode(a,b,api.fixture(),'page');const native=r.status!=='unsupported';if(!native){
      // Actual old OSMD render, synthetic rule + DOM merge on only noteheads. This validates detection, NOT native 2.3.x behavior.
      const Old=opensheetmusicdisplay.OpenSheetMusicDisplay;window.opensheetmusicdisplay={...opensheetmusicdisplay,OpenSheetMusicDisplay:class extends Old{constructor(...args){super(...args);this.EngravingRules.SVGMergeSingleChildGroups=false;this._host=args[0];}render(...args){const x=super.render(...args);if(this.EngravingRules.SVGMergeSingleChildGroups)for(const g of this._host.querySelectorAll('g.vf-notehead')){if(g.children.length!==1||g.firstElementChild.localName!=='path'||g.getAttribute('transform'))continue;const path=g.firstElementChild;for(const attr of g.attributes){if(attr.name==='class')for(const c of g.classList)path.classList.add(c);else if(!path.hasAttribute(attr.name))path.setAttribute(attr.name,attr.value);}g.replaceWith(path);}return x;}}};r=await api.compareMode(a,b,api.fixture(),'page');}
      let single=await api.compareMode(a,b,api.fixture(),'singleline');const summary=x=>({status:x.status,reasons:x.reasons,risks:x.risks,reduction:x.reduction,base:x.baseline?.model,compact:x.compact?.model,heads:[x.baseline?.roles['vf-notehead'].count,x.compact?.roles['vf-notehead'].count]});return {native,page:summary(r),singleline:summary(single)};}''')
    browser.close()
print(json.dumps(result,ensure_ascii=False,indent=2))
if a.require_native and not result['native']:raise SystemExit('BLOCKED: actual bundle has no native merge rule')
for mode in ('page','singleline'):
    r=result[mode];assert r['base']['measures']==8 and r['heads'][0]==88,r
    assert r['heads'][0]==r['heads'][1],r
    if not result['native']:
        assert r['reduction']['nodes']>0,r
        assert any('descendant path selector' in s for s in r['risks']),r
print('PASS: native comparison executed' if result['native'] else 'PASS: real legacy rendering + synthetic merge risk detection (not native 2.3.1)')
