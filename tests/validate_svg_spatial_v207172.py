#!/usr/bin/env python3
"""Real Chromium SVG raster parity, OSMD and fixed-data-heavy fixture."""
from pathlib import Path
import json, os, shutil
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
    browser=pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
    try:
        page=browser.new_page(viewport={'width':1920,'height':1080})
        page.set_content('<div class="score-window" data-notation-style="classic"><div id="s" style="width:1800px"></div></div>')
        for f in ['vendor/opensheetmusicdisplay.min.js','vendor/flatbush-range-4.6.2.js','gpu-composer.js','engraving-style.js']:
            page.add_script_tag(path=str(root/'static'/f))
        css=(root/'static/stage.css').read_text();page.add_style_tag(content=css)
        results=page.evaluate('''async ({xml,css})=>{
          const container=document.querySelector('#s'),o=new opensheetmusicdisplay.OpenSheetMusicDisplay(container,{backend:'svg',renderSingleHorizontalStaffline:true,drawTitle:false});
          await o.load(xml);o.EngravingRules.SVGMergeSingleChildGroups=true;o.render();
          const svg=container.querySelector('svg'),T=ScoreGpuComposer._test,ns='http://www.w3.org/2000/svg';
          const stage={follower:{container},settings:{scene:{notationStyle:'classic'},effects:{drawScore:false,minimalMode:false,ink:'#111',paper:'#fff'}}};
          const w=svg.viewBox.baseVal.width,h=svg.viewBox.baseVal.height;
          const staff=svg.querySelector('g.osmd-staffline');
          const make=(tag,attrs,parent)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
          // Fixed geometry stress test (not the user's Liquid Epilogue project).
          const pixels=async(xml,width,height)=>{const url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));try{const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);return ctx.getImageData(0,0,width,height).data;}finally{URL.revokeObjectURL(url);}};
          const compare=async(label)=>{
            const before=performance.now(),a=T.buildSliceTemplate(svg,stage,css,'live'),baseBuild=performance.now()-before;
            const start=performance.now(),b=T.buildSliceTemplate(svg,stage,css,'live',true),spatialBuild=performance.now()-start;
            if(!a||!b||!b.spatialIndex||!b.spatialAudit.eligible)throw Error(JSON.stringify({label,a:!!a,b:b?.spatialAudit}));
            let oldChars=0,newChars=0,compared=0,diff=0,oldDecodeMs=0,newDecodeMs=0,culled=0;
            for(const [left,top,height] of [[0,0,h],[w*.13,0,h],[w*.37,40,h*.45],[w*.62,0,h],[w*.88,70,h*.6],[w-640,0,h]]){
              const crop={full:{left:0,top:0,width:w,height:h},visible:{left,top,width:640,height},width:1024,height:Math.ceil(height*1.6)};
              const box=T.cropGeometry(svg,crop),x=T.sliceXml(a,crop,box),y=T.sliceXml(b,crop,box);
              let t=performance.now();const pa=await pixels(x.xml,crop.width,crop.height);oldDecodeMs+=performance.now()-t;t=performance.now();const pb=await pixels(y.xml,crop.width,crop.height);newDecodeMs+=performance.now()-t;
              for(let i=0;i<pa.length;i+=4)if(pa[i]!==pb[i]||pa[i+1]!==pb[i+1]||pa[i+2]!==pb[i+2]||pa[i+3]!==pb[i+3])diff++;
              oldChars+=x.xml.length;newChars+=y.xml.length;compared+=pa.length/4;culled+=y.culled;
              if(!y.culled)throw Error('no culling in '+label);
            }
            if(diff||newChars>=oldChars)throw Error(JSON.stringify({label,diff,oldChars,newChars,spatial:b.spatialAudit}));
            return {label,oldChars,newChars,compared,diff,culled,baseBuild,spatialBuild,oldDecodeMs,newDecodeMs,eligible:b.spatialAudit.eligible,eligibleChars:b.spatialAudit.eligibleChars,splitGroups:b.spatialAudit.splitGroups,retained:b.spatialAudit.retained};
          };
          const results=[await compare('real OSMD classic')];
          const wide=make('g',{class:'vf-global-fixture'},svg);
          for(let i=0;i<480;i++){
            const x=12+(w-140)*i/480,y=96+(i%7)*12,g=make('g',{class:'vf-test-fixed',id:'fixture-'+i},i%3===0?wide:i%3===1?staff:svg);
            // Geometry remains small but the path's original data is large.
            let d=`M ${x} ${y}`;
            for(let j=0;j<45;j++)d+=` C ${x+1.25} ${y-2} ${x+2.5} ${y+4} ${x+(j%10)*2} ${y+2}`;
            make('path',{d,fill:'none',stroke:'#594a37','stroke-width':'1.2'},g);
          }
          // A long intersecting connector must never disappear. Text, transform,
          // resource references and masks remain fixed (not indexed).
          make('path',{d:`M 0 22 L ${w} 22`,stroke:'#983933',fill:'none','stroke-width':'3'},svg);
          make('text',{x:w*.3,y:45,'font-size':'30'},staff).textContent='Retain this text';
          const transformed=make('g',{transform:'translate(500 0)'},staff);make('rect',{x:20,y:10,width:20,height:30},transformed);
          const defs=make('defs',{},svg),gradient=make('linearGradient',{id:'safe-resource'},defs);make('stop',{offset:'0','stop-color':'#234567'},gradient);
          make('rect',{x:5,y:25,width:50,height:5,fill:'url(#safe-resource)'},staff);
          for(const style of ['classic','jazz','manuscript','ink-sketch']){
            stage.settings.scene.notationStyle=style;container.parentElement.dataset.notationStyle=style;
            if(style==='ink-sketch')ScoreEngravingStyle.apply(container,style);
            const r=await compare('stress '+style);if(!r.splitGroups||!r.retained['text-or-resource']||!r.retained['paint-or-transform'])throw Error('retention audit absent');results.push(r);
          }
          // Exercise the actual getSvg cache-miss path, not only its helpers.
          const c=Object.create(T.GPUComposer.prototype);
          Object.assign(c,{stage,svgIds:new WeakMap(),nextSvgId:0,frameNumber:1,svgCache:new WeakMap(),tileCache:new Map(),sliceTemplates:new Map(),sliceOwner:null,sliceSettings:null,sliceSignature:'',sliceStats:{templates:0,sliced:0,legacy:0,retries:0,groupsKept:0,groupsTotal:0,xmlChars:0,templateBuildMs:0,serializeMs:0,imageDecodeMs:0},ownedSources:new Set(),retiredImages:[],tileBytes:0,cacheHits:0,cacheMisses:0,isClosed:false});
          c.configureSpatial172(true);
          const cropAt=left=>({full:{left:0,top:0,width:w,height:h},visible:{left,top:0,width:640,height:h},width:1024,height:Math.ceil(h*1.6)});
          for(let i=0;i<4;i++)await c.getSvg(svg,stage,css,cropAt(w*i*.16),'runtime-'+i,'live');
          const audit=c.sliceStats.spatial172;
          if(audit.checkedTiles!==3||audit.culledTiles!==4||audit.mismatches!==0||audit.savedChars<=0||c.tileCache.size!==4)throw Error('runtime audit '+JSON.stringify(audit));
          // Simulate an incorrect spatial query: it must be rejected before
          // inserting a wrong image into the cache or issuing encoder frames.
          const template=c.sliceTemplates.get('live');template.spatialChecks=0;template.spatialIndex.search=()=>[];
          let rejected=false;try{await c.getSvg(svg,stage,css,cropAt(0),'bad-index','live');}catch(e){rejected=e.message==='Spatial SVG tile parity failed';}
          if(!rejected||audit.mismatches!==1||c.tileCache.size!==4)throw Error('runtime mismatch guard');
          results.push({label:'runtime getSvg',checkedTiles:audit.checkedTiles,checkedPixels:audit.checkedPixels,mismatchRejected:rejected});
          const unsafe=T.buildSliceTemplate(svg,stage,css+'\\n.vf-test-fixed:first-child{opacity:.5}','live',true);
          if(!unsafe||unsafe.spatialIndex)throw Error('changed/structural CSS must not use spatial path');
          stage.settings.effects.drawScore=true;if(T.buildSliceTemplate(svg,stage,css,'live',true))throw Error('live reveal must not use spatial path');stage.settings.effects.drawScore=false;
          svg.setAttribute('data-engraving-material-v13','fixture');const mat=T.buildSliceTemplate(svg,stage,css,'live',true);if(!mat||mat.spatialIndex)throw Error('material must not use spatial path');svg.removeAttribute('data-engraving-material-v13');
          return results;
        }''',{'xml':(root/'examples/dream-journey/dream-journey.musicxml').read_text(),'css':css})
        print(json.dumps(results,indent=2));print('PASS: real OSMD and fixed-geometry stress fixture; four styles, exact raster equality, retained text/resources/transform, CSS/material/reveal fallback')
    finally:
        browser.close()
