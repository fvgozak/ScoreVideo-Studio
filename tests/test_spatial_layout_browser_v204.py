#!/usr/bin/env python3
"""Check adaptive engraving against the bundled OSMD in Chromium."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, args=['--no-sandbox'])
    try:
        page = browser.new_page()
        page.set_content('<div id="score" style="width:1000px"></div>')
        for file in (
            'static/vendor/opensheetmusicdisplay.min.js',
            'tools/cinematic-spacing-v203/lab.js',
            'static/cinematic/spatial-layout-v204.js',
        ):
            page.add_script_tag(path=str(ROOT / file))
        results = page.evaluate('''async () => {
          const host=document.querySelector('#score'),xml=ScoreAdaptiveSpacingV203.fixture(),out=[];
          for(const preset of ['cinematic-balanced','continuous-flow','invalid-timing']){
            host.replaceChildren();
            const osmd=new opensheetmusicdisplay.OpenSheetMusicDisplay(host,{
              backend:'svg',autoResize:false,drawTitle:false,drawComposer:false,
              renderSingleHorizontalStaffline:true,newSystemFromXML:false,
              newPageFromXML:false,newSystemFromNewPageInXML:false
            });
            await osmd.load(xml);
            osmd.EngravingRules.SheetMaximumWidth=1000000;
            osmd.EngravingRules.RenderSingleHorizontalStaffline=true;
            osmd.render();
            const before=host.querySelectorAll('.vf-notehead').length;
            const follower={osmd,container:host,scrollMode:'horizontal',
              effects:{scoreSpacingPreset:preset==='invalid-timing'?'cinematic-balanced':preset},
              tempoMap:preset==='invalid-timing'?[]:[{beat:0,bpm:120}],
              scoreBeatToMidi:beat=>beat*.5+.5*Math.sin(beat*.5),midiToAudio:t=>t};
            const report=ScoreSpatialLayoutV204.apply(follower,()=>osmd.render());
            out.push({preset,status:report.status,growth:report.growth??null,
              changed:report.changedMeasures??0,before,
              after:host.querySelectorAll('.vf-notehead').length,
              measures:osmd.GraphicSheet.MeasureList.length});
            osmd.clear();
          }
          return out;
        }''')
    finally:
        browser.close()

for row in results:
    assert row['measures'] == 8 and row['before'] == row['after'] == 88, row
    if row['preset'] == 'invalid-timing':
        assert row['status'] == 'fallback', row
    else:
        assert row['status'] == 'applied' and row['changed'] > 0, row
        assert 0 < row['growth'] <= .1201, row
print('PASS: Chromium adaptive spacing, eight measures, noteheads, growth guard, timing fallback', results)
